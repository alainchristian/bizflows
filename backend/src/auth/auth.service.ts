import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { EMAIL_PROVIDER, type EmailProvider } from '../common/email/email-provider.interface.js';
import { extractSafeMailErrorCode } from '../common/email/smtp-email.provider.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { JwtPayload } from '../common/types/jwt-payload.type.js';
import { User } from '../users/entities/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { AuthActionTokensService } from './auth-action-tokens.service.js';
import { AuthActionTokenPurpose } from './entities/auth-action-token.entity.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResult extends AuthTokens {
  user: Pick<User, 'id' | 'email' | 'fullName'> & {
    emailVerified: boolean;
    emailVerifiedAt: string | null;
  };
}

const PASSWORD_SALT_ROUNDS = 10;

export const FORGOT_PASSWORD_RESPONSE_MESSAGE =
  'If an account with that email exists, a password reset link has been sent.';
export const INVALID_RESET_TOKEN_MESSAGE = 'Invalid or expired password reset link';
export const INVALID_VERIFICATION_TOKEN_MESSAGE = 'Invalid or expired email verification link';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly authActionTokensService: AuthActionTokensService,
    @Inject(EMAIL_PROVIDER) private readonly emailProvider: EmailProvider,
    private readonly dataSource: DataSource,
    @Optional() private readonly tenantContext?: TenantContextStore,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_SALT_ROUNDS);
    const user = await this.usersService.create({
      email,
      passwordHash,
      fullName: dto.fullName,
    });

    // Issue verification token (already committed), then dispatch mail
    // asynchronously so registration never waits for the mail server.
    await this.scheduleVerificationEmailAfterCommit(user);

    return this.buildAuthResult(user);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.buildAuthResult(user);
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Tokens issued before token_version existed have payload.tv === undefined (treated as 0).
    const tokenVersion = payload.tv ?? 0;
    const currentVersion = user.tokenVersion ?? 0;
    if (tokenVersion !== currentVersion) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return this.buildAuthResult(user);
  }

  /**
   * Always returns the exact same response immediately, then performs the lookup,
   * token issuance, and email delivery asynchronously so timing cannot reveal
   * whether an account exists. Never logs tokens or links.
   */
  forgotPassword(email: string): { message: string } {
    const normalized = email.trim().toLowerCase();
    setImmediate(() => {
      void this.deliverPasswordResetEmail(normalized);
    });
    return { message: FORGOT_PASSWORD_RESPONSE_MESSAGE };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_SALT_ROUNDS);

    // Consume token and apply password reset atomically in one transaction so a
    // failure updating the user never burns the reset link.
    await this.dataSource.transaction(async (manager) => {
      const consumed = await this.authActionTokensService.consumeToken(
        dto.token,
        AuthActionTokenPurpose.PASSWORD_RESET,
        manager,
      );
      if (!consumed) {
        throw new BadRequestException(INVALID_RESET_TOKEN_MESSAGE);
      }

      await this.usersService.applyPasswordReset(consumed.userId, passwordHash, manager);
    });

    return { message: 'Your password has been reset. You can now log in.' };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    await this.dataSource.transaction(async (manager) => {
      const consumed = await this.authActionTokensService.consumeToken(
        token,
        AuthActionTokenPurpose.EMAIL_VERIFICATION,
        manager,
      );
      if (!consumed) {
        throw new BadRequestException(INVALID_VERIFICATION_TOKEN_MESSAGE);
      }

      await this.usersService.markEmailVerified(consumed.userId, manager);
    });

    return { message: 'Your email address has been verified.' };
  }

  async resendVerification(userId: string): Promise<{ message: string }> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }
    if (user.emailVerifiedAt) {
      return { message: 'Your email address is already verified.' };
    }

    const { rawToken } = await this.authActionTokensService.issueToken(
      user.id,
      AuthActionTokenPurpose.EMAIL_VERIFICATION,
    );
    const recipient = { email: user.email, fullName: user.fullName };
    const dispatch = () => {
      void this.deliverVerificationMail(recipient, rawToken);
    };
    if (this.tenantContext) {
      this.tenantContext.runAfterCommit(dispatch);
    } else {
      setImmediate(dispatch);
    }
    return { message: 'Verification email sent.' };
  }

  private async deliverVerificationMail(
    recipient: Pick<User, 'email' | 'fullName'>,
    rawToken: string,
  ): Promise<void> {
    try {
      await this.sendVerificationMail(recipient, rawToken);
    } catch (err) {
      // Never log the mail error message, link, token, or recipient address.
      const { code } = extractSafeMailErrorCode(err);
      this.logger.error(`Failed to send verification email (${code})`);
    }
  }

  private async scheduleVerificationEmailAfterCommit(user: User): Promise<void> {
    try {
      const { rawToken } = await this.authActionTokensService.issueToken(
        user.id,
        AuthActionTokenPurpose.EMAIL_VERIFICATION,
      );
      const recipient = { email: user.email, fullName: user.fullName };
      const dispatch = () => {
        void this.deliverVerificationMail(recipient, rawToken);
      };
      if (this.tenantContext) {
        this.tenantContext.runAfterCommit(dispatch);
      } else {
        setImmediate(dispatch);
      }
    } catch (err) {
      // Never log the verification link, token, or email address, and never fail registration.
      const { code } = extractSafeMailErrorCode(err);
      this.logger.error(`Failed to issue verification email token (${code})`);
    }
  }

  private async sendVerificationMail(
    user: Pick<User, 'email' | 'fullName'>,
    rawToken: string,
  ): Promise<void> {
    const verifyLink = `${this.getAppBaseUrl()}/verify-email#${rawToken}`;
    await this.emailProvider.send({
      to: user.email,
      subject: 'Verify your BizFlow email address',
      text:
        `Hi ${user.fullName},\n\n` +
        `Please verify your email address within 24 hours using the link below:\n\n` +
        `${verifyLink}\n\n` +
        `If you did not create a BizFlow account, you can safely ignore this email.`,
    });
  }

  private async deliverPasswordResetEmail(email: string): Promise<void> {
    try {
      const user = await this.usersService.findByEmail(email);
      if (!user) {
        return;
      }

      const { rawToken } = await this.authActionTokensService.issueToken(
        user.id,
        AuthActionTokenPurpose.PASSWORD_RESET,
      );
      const resetLink = `${this.getAppBaseUrl()}/reset-password#${rawToken}`;

      await this.emailProvider.send({
        to: user.email,
        subject: 'Reset your BizFlow password',
        text:
          `Hi ${user.fullName},\n\n` +
          `We received a request to reset your BizFlow password. Use the link below within 1 hour:\n\n` +
          `${resetLink}\n\n` +
          `If you did not request this, you can safely ignore this email.`,
      });
    } catch (err) {
      // Never log the mail error message, reset link, token, or recipient address.
      const { code } = extractSafeMailErrorCode(err);
      this.logger.error(`Failed to send password reset email (${code})`);
    }
  }

  private getAppBaseUrl(): string {
    const raw = this.configService.get<string>('APP_BASE_URL') ?? 'http://localhost:5173';
    return raw.replace(/\/+$/, '');
  }

  private async buildAuthResult(user: User): Promise<AuthResult> {
    const tokens = await this.issueTokens(user);
    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        emailVerified: Boolean(user.emailVerifiedAt),
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
      },
    };
  }

  private async issueTokens(user: User): Promise<AuthTokens> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      tv: user.tokenVersion ?? 0,
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.configService.get<number>(
          'JWT_ACCESS_EXPIRES_IN_SECONDS',
        ),
      }),
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.configService.get<number>(
          'JWT_REFRESH_EXPIRES_IN_SECONDS',
        ),
      }),
    ]);

    return { accessToken, refreshToken };
  }
}

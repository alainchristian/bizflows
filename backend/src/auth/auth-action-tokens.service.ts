import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthActionToken, AuthActionTokenPurpose } from './entities/auth-action-token.entity.js';

const TOKEN_TTL_MS: Record<AuthActionTokenPurpose, number> = {
  [AuthActionTokenPurpose.PASSWORD_RESET]: 60 * 60 * 1000, // 1 hour
  [AuthActionTokenPurpose.EMAIL_VERIFICATION]: 24 * 60 * 60 * 1000, // 24 hours
};

export function hashAuthActionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

@Injectable()
export class AuthActionTokensService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Generates a fresh 32-byte random token, stores only its SHA-256 hash,
   * and cancels all previously unused tokens for the same user and purpose.
   */
  async issueToken(
    userId: string,
    purpose: AuthActionTokenPurpose,
  ): Promise<{ rawToken: string; expiresAt: Date }> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashAuthActionToken(rawToken);
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS[purpose]);

    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE "auth_action_tokens"
         SET "used_at" = now()
         WHERE "user_id" = $1
           AND "purpose" = $2
           AND "used_at" IS NULL`,
        [userId, purpose],
      );

      const entity = manager.create(AuthActionToken, {
        userId,
        purpose,
        tokenHash,
        expiresAt,
        usedAt: null,
      });
      await manager.save(entity);
    });

    return { rawToken, expiresAt };
  }

  /**
   * Atomically consumes a valid, unexpired, unused token for the given purpose.
   * Enforces single-use under concurrent requests via a single UPDATE ... RETURNING.
   */
  async consumeToken(
    rawToken: string,
    purpose: AuthActionTokenPurpose,
  ): Promise<{ id: string; userId: string } | null> {
    if (!rawToken || rawToken.length > 256) {
      return null;
    }
    const tokenHash = hashAuthActionToken(rawToken);

    // TypeORM's Postgres driver returns `[rows, affectedCount]` for `UPDATE ... RETURNING`.
    const [rows] = (await this.dataSource.query(
      `UPDATE "auth_action_tokens"
       SET "used_at" = now()
       WHERE "token_hash" = $1
         AND "purpose" = $2
         AND "used_at" IS NULL
         AND "expires_at" > now()
       RETURNING "id", "user_id"`,
      [tokenHash, purpose],
    )) as [Array<{ id: string; user_id: string }>, number];

    const consumed = rows?.[0];
    if (!consumed) {
      return null;
    }
    return { id: consumed.id, userId: consumed.user_id };
  }
}

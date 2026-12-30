import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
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
  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly tenantContext?: TenantContextStore,
  ) {}

  /**
   * Generates a fresh 32-byte random token, stores only its SHA-256 hash,
   * and cancels all previously unused tokens for the same user and purpose.
   * Reuses the active request transaction when present so a request never
   * acquires a second pooled connection.
   */
  async issueToken(
    userId: string,
    purpose: AuthActionTokenPurpose,
    explicitManager?: EntityManager,
  ): Promise<{ rawToken: string; expiresAt: Date }> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashAuthActionToken(rawToken);
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS[purpose]);

    const runWithManager = async (manager: EntityManager) => {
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
    };

    const existingManager = explicitManager ?? this.tenantContext?.getActiveManager();
    if (existingManager) {
      await runWithManager(existingManager);
    } else {
      await this.dataSource.transaction(runWithManager);
    }

    return { rawToken, expiresAt };
  }

  /**
   * Atomically consumes a valid, unexpired, unused token for the given purpose.
   * Enforces single-use under concurrent requests via a single UPDATE ... RETURNING.
   */
  async consumeToken(
    rawToken: string,
    purpose: AuthActionTokenPurpose,
    explicitManager?: EntityManager,
  ): Promise<{ id: string; userId: string } | null> {
    if (!rawToken || rawToken.length > 256) {
      return null;
    }
    const tokenHash = hashAuthActionToken(rawToken);
    const manager = explicitManager ?? this.tenantContext?.getActiveManager() ?? this.dataSource.manager;

    // TypeORM's Postgres driver returns `[rows, affectedCount]` for `UPDATE ... RETURNING`.
    const [rows] = (await manager.query(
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

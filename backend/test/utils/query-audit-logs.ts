import { INestApplication } from '@nestjs/common';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';

/**
 * Reads `audit_logs` rows for one entity directly, bypassing the app --
 * same reasoning and same session-variable technique as
 * `backdateColumn` (see that file), just a SELECT instead of an UPDATE.
 */
export async function queryAuditLogs(
  app: INestApplication<App>,
  options: { entityId: string; organizationId: string; userId: string },
): Promise<
  Array<{ action: string; old_value: Record<string, unknown>; new_value: Record<string, unknown> }>
> {
  const dataSource = app.get(DataSource);
  const queryRunner = dataSource.createQueryRunner();
  await queryRunner.connect();
  try {
    await queryRunner.query("SELECT set_config('app.current_org_id', $1, false)", [
      options.organizationId,
    ]);
    await queryRunner.query("SELECT set_config('app.current_user_id', $1, false)", [
      options.userId,
    ]);
    return await queryRunner.query(
      `SELECT action, old_value, new_value FROM audit_logs WHERE entity_id = $1 ORDER BY created_at ASC`,
      [options.entityId],
    );
  } finally {
    await queryRunner.release();
  }
}

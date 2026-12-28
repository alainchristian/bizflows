import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Append-only (CLAUDE.md rule 6 / blueprint Section 31-32): no update or
 * delete path exists anywhere in the application layer for this entity,
 * and a database trigger (see the CreateAuditLogs migration) rejects any
 * UPDATE/DELETE outright as a second, DB-enforced line of defense.
 *
 * `actorUserId` is nullable for system-initiated entries -- e.g. the
 * overdue-invoice scheduled job, which has no user in its request context
 * because it has no request at all (see docs/architecture/scheduled-jobs.md).
 */
@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Column({ type: 'uuid', name: 'actor_user_id', nullable: true })
  actorUserId!: string | null;

  /** Free-form dotted action name, e.g. "invoice.status_changed", "credit_note.created". */
  @Column({ type: 'varchar' })
  action!: string;

  @Index()
  @Column({ type: 'varchar', name: 'entity_type' })
  entityType!: string;

  @Column({ type: 'uuid', name: 'entity_id' })
  entityId!: string;

  @Column({ type: 'jsonb', name: 'old_value', nullable: true })
  oldValue!: Record<string, unknown> | null;

  @Column({ type: 'jsonb', name: 'new_value', nullable: true })
  newValue!: Record<string, unknown> | null;

  @Column({ type: 'varchar', name: 'ip_address', nullable: true })
  ipAddress!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}

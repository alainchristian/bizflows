import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../../common/database/money.transformer.js';
import { QuotationResponseSource } from '../quotation-response-source.enum.js';
import { QuotationStatus } from '../quotation-status.enum.js';

@Entity('quotations')
@Index(['organizationId', 'number'], { unique: true })
export class Quotation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  /**
   * Sequential per organization (1, 2, 3, ...), displayed as e.g. "Q-0001".
   * Assigned at creation from `MAX(number) + 1` within the request's own
   * transaction; the unique index is the actual safety net against a race
   * producing a duplicate, acceptable at MVP scale/concurrency -- see
   * `quotations.service.ts`.
   */
  @Column({ type: 'integer' })
  number!: number;

  @Index()
  @Column({ type: 'uuid', name: 'customer_id' })
  customerId!: string;

  @Column({ type: 'enum', enum: QuotationStatus, default: QuotationStatus.DRAFT })
  status!: QuotationStatus;

  @Column({ type: 'char', length: 3, name: 'currency_code' })
  currencyCode!: string;

  @Column({ type: 'bigint', name: 'subtotal_amount', transformer: bigintTransformer })
  subtotalAmount!: number;

  @Column({ type: 'bigint', name: 'tax_total_amount', transformer: bigintTransformer })
  taxTotalAmount!: number;

  @Column({ type: 'bigint', name: 'total_amount', transformer: bigintTransformer })
  totalAmount!: number;

  @Column({ type: 'date', name: 'valid_until', nullable: true })
  validUntil!: string | null;

  @Column({ type: 'varchar', nullable: true })
  notes!: string | null;

  /** Object storage key of the last-generated PDF -- see StorageProvider. Set on send(). */
  @Column({ type: 'varchar', name: 'pdf_storage_key', nullable: true })
  pdfStorageKey!: string | null;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'emailed_at', nullable: true })
  emailedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'responded_at', nullable: true })
  respondedAt!: Date | null;

  @Column({
    type: 'enum',
    enum: QuotationResponseSource,
    enumName: 'quotation_response_source_enum',
    name: 'response_source',
    nullable: true,
  })
  responseSource!: QuotationResponseSource | null;

  @Column({ type: 'varchar', length: 100, name: 'responder_name', nullable: true })
  responderName!: string | null;

  @Column({ type: 'varchar', length: 500, name: 'response_reason', nullable: true })
  responseReason!: string | null;

  @Column({ type: 'timestamptz', name: 'response_seen_at', nullable: true })
  responseSeenAt!: Date | null;

  @Column({ type: 'uuid', name: 'response_seen_by_user_id', nullable: true })
  responseSeenByUserId!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}

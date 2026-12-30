import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/database/money.transformer.js';
import { InvoiceStatus } from '../invoice-status.enum.js';

@Entity('invoices')
@Index(['organizationId', 'number'], { unique: true })
@Index(['quotationId'], { unique: true, where: '"quotation_id" IS NOT NULL' })
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  /**
   * Sequential per organization, reserved atomically from
   * `organization_settings.invoice_number_next` under a row lock -- see
   * docs/architecture/invoicing.md for why this (not the quotation
   * module's `MAX(number)+1`) is the concurrency-safe mechanism, and
   * `InvoicesRepository.reserveNextNumber`.
   */
  @Column({ type: 'integer' })
  number!: number;

  /**
   * Snapshot of `organization_settings.invoice_number_prefix` at the
   * moment this invoice reserved its number -- a later change to the
   * org's prefix must never retroactively change how an already-issued
   * invoice number displays.
   */
  @Column({ type: 'varchar', name: 'number_prefix' })
  numberPrefix!: string;

  @Index()
  @Column({ type: 'uuid', name: 'customer_id' })
  customerId!: string;

  /**
   * Set only when this invoice was created via quotation conversion.
   * The unique index (see migration) is what makes conversion idempotent
   * at the database layer, not just in the service's own check.
   */
  @Column({ type: 'uuid', name: 'quotation_id', nullable: true })
  quotationId!: string | null;

  @Column({ type: 'enum', enum: InvoiceStatus, default: InvoiceStatus.DRAFT })
  status!: InvoiceStatus;

  @Column({ type: 'char', length: 3, name: 'currency_code' })
  currencyCode!: string;

  @Column({ type: 'bigint', name: 'subtotal_amount', transformer: bigintTransformer })
  subtotalAmount!: number;

  @Column({ type: 'bigint', name: 'tax_total_amount', transformer: bigintTransformer })
  taxTotalAmount!: number;

  @Column({ type: 'bigint', name: 'total_amount', transformer: bigintTransformer })
  totalAmount!: number;

  @Column({ type: 'date', name: 'due_date' })
  dueDate!: string;

  @Column({ type: 'varchar', nullable: true })
  notes!: string | null;

  @Column({ type: 'varchar', name: 'pdf_storage_key', nullable: true })
  pdfStorageKey!: string | null;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'emailed_at', nullable: true })
  emailedAt!: Date | null;

  @Column({ type: 'timestamptz', name: 'voided_at', nullable: true })
  voidedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/database/money.transformer.js';
import { PaymentMethod } from '../payment-method.enum.js';
import { PaymentStatus } from '../payment-status.enum.js';

/**
 * Customer-facing payment recorded against an invoice (Step 10).
 * Strictly separate from BizFlow's own `subscriptions` billing domain
 * (CLAUDE.md rule 8). Monetary amounts are integer minor units (`bigint`).
 */
@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'customer_id' })
  customerId!: string;

  @Column({ type: 'bigint', transformer: bigintTransformer })
  amount!: number;

  @Column({ type: 'char', length: 3, name: 'currency_code' })
  currencyCode!: string;

  @Column({ type: 'enum', enum: PaymentMethod, default: PaymentMethod.BANK_TRANSFER })
  method!: PaymentMethod;

  @Column({ type: 'enum', enum: PaymentStatus, default: PaymentStatus.COMPLETED })
  status!: PaymentStatus;

  @Column({ type: 'varchar', default: 'manual' })
  provider!: string;

  @Column({ type: 'varchar', name: 'provider_reference', nullable: true })
  providerReference!: string | null;

  @Column({ type: 'varchar', name: 'idempotency_key', nullable: true })
  idempotencyKey!: string | null;

  @Column({ type: 'timestamptz', name: 'paid_at' })
  paidAt!: Date;

  @Column({ type: 'varchar', nullable: true })
  notes!: string | null;

  @Column({ type: 'timestamptz', name: 'refunded_at', nullable: true })
  refundedAt!: Date | null;

  @Column({ type: 'varchar', name: 'refund_reason', nullable: true })
  refundReason!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}

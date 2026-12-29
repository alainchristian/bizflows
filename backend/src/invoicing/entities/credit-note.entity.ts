import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/database/money.transformer.js';

/**
 * A distinct document referencing an invoice, never a mutation of the
 * invoice's own line items -- the invoice stays an unaltered historical
 * record; a correction/refund is always a new, separately-numbered
 * credit note. No line items or status lifecycle for MVP (blueprint
 * Section 16 only asks for "FK invoice_id, for corrections/refund
 * documentation") -- a single amount + reason is enough to document the
 * correction; Phase 2 can add line-item-level credit notes if a real
 * need for that granularity shows up.
 */
@Entity('credit_notes')
@Index(['organizationId', 'number'], { unique: true })
export class CreditNote {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId!: string;

  /** Sequential per organization, same locked-counter mechanism as invoices. */
  @Column({ type: 'integer' })
  number!: number;

  @Column({ type: 'char', length: 3, name: 'currency_code' })
  currencyCode!: string;

  @Column({ type: 'bigint', transformer: bigintTransformer })
  amount!: number;

  @Column({ type: 'varchar' })
  reason!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/database/money.transformer.js';

/**
 * Identical snapshot shape to `quotation_items` (see that entity's doc
 * comment and docs/architecture/tax-engine.md) -- every priced/tax field
 * is fixed at creation time, never re-joined to `catalog_items`/`tax_rules`.
 * When created via quotation conversion, these fields are copied directly
 * from the quotation's own already-snapshotted items, not re-resolved.
 */
@Entity('invoice_items')
export class InvoiceItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId!: string;

  @Column({ type: 'uuid', name: 'catalog_item_id' })
  catalogItemId!: string;

  @Column({ type: 'integer' })
  position!: number;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'varchar', nullable: true })
  description!: string | null;

  @Column({ type: 'integer' })
  quantity!: number;

  @Column({ type: 'bigint', name: 'unit_price_amount', transformer: bigintTransformer })
  unitPriceAmount!: number;

  @Column({ type: 'bigint', name: 'line_amount', transformer: bigintTransformer })
  lineAmount!: number;

  @Column({ type: 'uuid', name: 'tax_rule_id', nullable: true })
  taxRuleId!: string | null;

  @Column({ type: 'varchar', name: 'tax_rule_name', nullable: true })
  taxRuleName!: string | null;

  @Column({ type: 'integer', name: 'tax_rate_basis_points', default: 0 })
  taxRateBasisPoints!: number;

  @Column({ type: 'boolean', name: 'tax_is_inclusive', default: false })
  taxIsInclusive!: boolean;

  @Column({ type: 'bigint', name: 'line_taxable_amount', transformer: bigintTransformer })
  lineTaxableAmount!: number;

  @Column({ type: 'bigint', name: 'line_tax_amount', transformer: bigintTransformer })
  lineTaxAmount!: number;

  @Column({ type: 'bigint', name: 'line_total_amount', transformer: bigintTransformer })
  lineTotalAmount!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}

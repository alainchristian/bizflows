import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../../common/database/money.transformer.js';

/**
 * Every priced/tax field here is a snapshot taken from the referenced
 * `catalog_items`/`tax_rules` row at creation time, per
 * docs/architecture/tax-engine.md's "snapshot, don't recompute" rule --
 * `catalogItemId`/`taxRuleId` are kept only for traceability (e.g. "what was
 * this quoted from?"), never re-joined to compute a total. Editing the
 * catalog item's price or the tax rule's rate later must never change an
 * existing quotation.
 */
@Entity('quotation_items')
export class QuotationItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'quotation_id' })
  quotationId!: string;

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

  /** Snapshot of catalog_items.price_amount at creation time. */
  @Column({ type: 'bigint', name: 'unit_price_amount', transformer: bigintTransformer })
  unitPriceAmount!: number;

  /** unitPriceAmount * quantity -- the "amount" given to TaxCalculationService. */
  @Column({ type: 'bigint', name: 'line_amount', transformer: bigintTransformer })
  lineAmount!: number;

  /** Nullable snapshot references, kept only for traceability -- see class doc. */
  @Column({ type: 'uuid', name: 'tax_rule_id', nullable: true })
  taxRuleId!: string | null;

  @Column({ type: 'varchar', name: 'tax_rule_name', nullable: true })
  taxRuleName!: string | null;

  @Column({ type: 'integer', name: 'tax_rate_basis_points', default: 0 })
  taxRateBasisPoints!: number;

  @Column({ type: 'boolean', name: 'tax_is_inclusive', default: false })
  taxIsInclusive!: boolean;

  /** taxableAmount/taxTotal/total below are TaxCalculationService's output for this line, stored as-computed. */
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

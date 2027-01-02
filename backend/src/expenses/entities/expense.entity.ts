import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/database/money.transformer.js';
import { ExpensePaymentMethod } from '../expense-payment-method.enum.js';
import { ExpenseStatus } from '../expense-status.enum.js';

@Entity('expenses')
export class Expense {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid', name: 'organization_id' })
  organizationId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'category_id' })
  categoryId!: string;

  @Index()
  @Column({ type: 'uuid', name: 'created_by_user_id' })
  createdByUserId!: string;

  @Column({ type: 'date', name: 'expense_date' })
  expenseDate!: string;

  @Column({ type: 'varchar', length: 500 })
  description!: string;

  @Column({ type: 'bigint', transformer: bigintTransformer })
  amount!: number;

  @Column({ type: 'char', length: 3, name: 'currency_code' })
  currencyCode!: string;

  @Column({ type: 'varchar', length: 200, name: 'supplier_name', nullable: true })
  supplierName!: string | null;

  @Column({
    type: 'enum',
    enum: ExpensePaymentMethod,
    name: 'payment_method',
    nullable: true,
  })
  paymentMethod!: ExpensePaymentMethod | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference!: string | null;

  @Column({
    type: 'enum',
    enum: ExpenseStatus,
    default: ExpenseStatus.RECORDED,
  })
  status!: ExpenseStatus;

  @Column({ type: 'timestamptz', name: 'voided_at', nullable: true })
  voidedAt!: Date | null;

  @Column({ type: 'uuid', name: 'voided_by_user_id', nullable: true })
  voidedByUserId!: string | null;

  @Column({ type: 'varchar', length: 500, name: 'void_reason', nullable: true })
  voidReason!: string | null;

  @Column({ type: 'int', default: 1 })
  version!: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}

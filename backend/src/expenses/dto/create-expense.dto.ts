import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsSupportedCurrencyCode } from '../../common/intl/validators.js';
import { ExpensePaymentMethod } from '../expense-payment-method.enum.js';

export const MAX_EXPENSE_AMOUNT = 9_000_000_000_000_000;

function trimOptionalString({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export class CreateExpenseDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'expenseDate must be a calendar date in YYYY-MM-DD format',
  })
  expenseDate!: string;

  @IsUUID()
  categoryId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_EXPENSE_AMOUNT)
  amount!: number;

  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode!: string;

  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(200)
  supplierName?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsEnum(ExpensePaymentMethod)
  paymentMethod?: ExpensePaymentMethod | null;

  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(120)
  reference?: string | null;
}

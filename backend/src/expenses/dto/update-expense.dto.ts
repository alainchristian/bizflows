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
import { MAX_EXPENSE_AMOUNT } from './create-expense.dto.js';

function trimOptionalNullableString({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export class UpdateExpenseDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'expenseDate must be a calendar date in YYYY-MM-DD format',
  })
  expenseDate?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_EXPENSE_AMOUNT)
  amount?: number;

  @IsOptional()
  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode?: string;

  @IsOptional()
  @Transform(trimOptionalNullableString)
  @IsString()
  @MaxLength(200)
  supplierName?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? null : value))
  @IsEnum(ExpensePaymentMethod)
  paymentMethod?: ExpensePaymentMethod | null;

  @IsOptional()
  @Transform(trimOptionalNullableString)
  @IsString()
  @MaxLength(120)
  reference?: string | null;

  /**
   * Expected current version for optimistic concurrency control.
   * When provided and mismatched, the update fails with 409 Conflict
   * instead of silently overwriting a concurrent change.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

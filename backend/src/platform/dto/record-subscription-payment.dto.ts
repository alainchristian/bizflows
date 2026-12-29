import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const SUBSCRIPTION_PAYMENT_METHODS = [
  'mobile_money',
  'bank_transfer',
  'cash',
  'other',
] as const;

export type SubscriptionPaymentMethod = (typeof SUBSCRIPTION_PAYMENT_METHODS)[number];

export class RecordSubscriptionPaymentDto {
  @IsIn(['starter', 'business'])
  planCode!: 'starter' | 'business';

  @IsIn(['RWF', 'USD'])
  currency!: 'RWF' | 'USD';

  @IsInt()
  @Min(1)
  @Max(24)
  months!: number;

  @IsIn(SUBSCRIPTION_PAYMENT_METHODS)
  method!: SubscriptionPaymentMethod;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Matches(/^[^\0]*$/, { message: 'reference must not contain NUL characters' })
  @MinLength(1)
  @MaxLength(200)
  reference!: string;

  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  amount!: number;
}

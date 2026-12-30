import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CancelSubscriptionPaymentDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Matches(/^[^\0]*$/, { message: 'reason must not contain NUL characters' })
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

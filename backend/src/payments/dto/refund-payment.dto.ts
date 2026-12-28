import { IsString, MinLength } from 'class-validator';

export class RefundPaymentDto {
  @IsString()
  @MinLength(1)
  reason!: string;
}

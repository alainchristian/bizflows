import { IsInt, IsString, Min, MinLength } from 'class-validator';

export class CreateCreditNoteDto {
  /** Integer minor units, per CLAUDE.md's money rule -- validated against the invoice's total in the service. */
  @IsInt()
  @Min(1)
  amount!: number;

  @IsString()
  @MinLength(1)
  reason!: string;
}

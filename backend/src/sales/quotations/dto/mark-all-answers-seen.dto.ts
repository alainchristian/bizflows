import { IsUUID } from 'class-validator';

export class MarkAllAnswersSeenDto {
  @IsUUID()
  upToQuotationId!: string;
}

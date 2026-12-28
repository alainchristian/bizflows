import { IsDateString, IsOptional } from 'class-validator';

/** Defaults to net-30 from today when omitted -- see InvoicesService.convertFromQuotation. */
export class ConvertQuotationDto {
  @IsOptional()
  @IsDateString()
  dueDate?: string;
}

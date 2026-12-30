import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { IsSupportedCurrencyCode } from '../../common/intl/validators.js';
import { CreateInvoiceItemDto } from './create-invoice-item.dto.js';

export class CreateInvoiceDto {
  @IsUUID()
  customerId!: string;

  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode!: string;

  @IsDateString()
  dueDate!: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateInvoiceItemDto)
  items!: CreateInvoiceItemDto[];
}

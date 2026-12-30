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
import { IsSupportedCurrencyCode } from '../../../common/intl/validators.js';
import { CreateQuotationItemDto } from './create-quotation-item.dto.js';

export class CreateQuotationDto {
  @IsUUID()
  customerId!: string;

  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode!: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateQuotationItemDto)
  items!: CreateQuotationItemDto[];
}

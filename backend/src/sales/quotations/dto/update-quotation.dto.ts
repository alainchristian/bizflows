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

/** Only ever applied while the quotation is still `draft` -- see QuotationsService.update. */
export class UpdateQuotationDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode?: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  /** When given, replaces the entire line-item set. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateQuotationItemDto)
  items?: CreateQuotationItemDto[];
}

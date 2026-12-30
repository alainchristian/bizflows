import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
} from 'class-validator';
import { IsSupportedCurrencyCode } from '../../common/intl/validators.js';
import { CatalogItemType } from '../catalog-item-type.enum.js';

export class CreateCatalogItemDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(CatalogItemType)
  type!: CatalogItemType;

  @IsInt()
  @Min(0)
  priceAmount!: number;

  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode!: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsUUID()
  taxRuleId?: string;
}

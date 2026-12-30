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

export class UpdateCatalogItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(CatalogItemType)
  type?: CatalogItemType;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceAmount?: number;

  @IsOptional()
  @IsString()
  @IsSupportedCurrencyCode()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Pass null to unlink the item's tax rule. */
  @IsOptional()
  @IsUUID()
  taxRuleId?: string | null;
}

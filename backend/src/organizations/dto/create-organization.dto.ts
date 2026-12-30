import { Transform } from 'class-transformer';
import { IsOptional, IsString, MinLength } from 'class-validator';
import { canonicalizeIanaTimezone } from '../../common/intl/reference-data.js';
import {
  IsSupportedCurrencyCode,
  IsValidCountryCode,
  IsValidIanaTimezone,
} from '../../common/intl/validators.js';

export class CreateOrganizationDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @IsValidCountryCode()
  countryCode!: string;

  @IsString()
  @IsSupportedCurrencyCode()
  baseCurrency!: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (canonicalizeIanaTimezone(value) ?? value.trim()) : value,
  )
  @IsString()
  @IsValidIanaTimezone()
  timezone?: string;

  @IsOptional()
  @IsString()
  industry?: string;
}

import { IsOptional, IsString, MinLength } from 'class-validator';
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
  @IsString()
  @IsValidIanaTimezone()
  timezone?: string;

  @IsOptional()
  @IsString()
  industry?: string;
}

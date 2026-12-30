import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { IsValidIanaTimezone } from '../../common/intl/validators.js';

export class UpdateOrganizationSettingsDto {
  @IsOptional()
  @IsString()
  dateFormat?: string;

  @IsOptional()
  @IsString()
  invoiceNumberPrefix?: string;

  @IsOptional()
  @IsBoolean()
  taxInclusivePricing?: boolean;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @IsValidIanaTimezone()
  timezone?: string;
}

import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { canonicalizeIanaTimezone } from '../../common/intl/reference-data.js';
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
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (canonicalizeIanaTimezone(value) ?? value.trim()) : value,
  )
  @IsString()
  @IsValidIanaTimezone()
  timezone?: string;
}

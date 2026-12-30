import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

function trimOrNull({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export class UpdateLeadDto {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Full name cannot be blank' })
  @MaxLength(200)
  fullName?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(200)
  companyName?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(255)
  email?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(100)
  source?: string | null;
}

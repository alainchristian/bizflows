import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

export function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

@ValidatorConstraint({ name: 'noControlCharacters', async: false })
export class NoControlCharactersConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value !== 'string') return false;
    return !hasControlCharacters(value);
  }

  defaultMessage(): string {
    return '$property must not contain control characters';
  }
}

export class AcceptPublicQuotationDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/^ +| +$/g, '') : value))
  @IsString()
  @Length(2, 100)
  @Validate(NoControlCharactersConstraint)
  responderName!: string;
}

export class DeclinePublicQuotationDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/^ +| +$/g, '') : value))
  @IsString()
  @Length(2, 100)
  @Validate(NoControlCharactersConstraint)
  responderName!: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') return value;
    const trimmed = value.replace(/^ +| +$/g, '');
    return trimmed.length === 0 ? undefined : trimmed;
  })
  @IsString()
  @MaxLength(500)
  @Validate(NoControlCharactersConstraint)
  reason?: string;
}

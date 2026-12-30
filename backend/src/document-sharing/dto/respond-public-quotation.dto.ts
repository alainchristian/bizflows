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

const EDGE_UNICODE_SPACES_RE = /^[\p{Zs}\u200B\uFEFF]+|[\p{Zs}\u200B\uFEFF]+$/gu;
const LETTER_OR_NUMBER_RE = /[\p{L}\p{N}]/gu;

export function trimUnicodeSpaces(value: string): string {
  return value.replace(EDGE_UNICODE_SPACES_RE, '');
}

/**
 * Returns true if `value` contains any forbidden character:
 * - ASCII C0 controls (U+0000–U+001F) or DEL (U+007F)
 * - C1 controls (U+0080–U+009F)
 * - Bidirectional override / isolate controls (U+202A–U+202E, U+2066–U+2069)
 * - Unpaired UTF-16 surrogates (U+D800–U+DFFF not forming a valid surrogate pair)
 *
 * Preserves U+200C (ZWNJ) and U+200D (ZWJ), which are required in several scripts.
 */
export function hasForbiddenPlainTextChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x80 && code <= 0x9f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return true; // lone high surrogate
      }
      i += 1; // valid surrogate pair
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true; // lone low surrogate
    }
  }
  return false;
}

export function hasAtLeastTwoLettersOrNumbers(value: string): boolean {
  const matches = value.match(LETTER_OR_NUMBER_RE);
  return (matches?.length ?? 0) >= 2;
}

@ValidatorConstraint({ name: 'safePlainText', async: false })
export class SafePlainTextConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value !== 'string') return false;
    return !hasForbiddenPlainTextChars(value);
  }

  defaultMessage(): string {
    return '$property contains unsupported or control characters';
  }
}

@ValidatorConstraint({ name: 'minTwoLettersOrNumbers', async: false })
export class MinTwoLettersOrNumbersConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    return hasAtLeastTwoLettersOrNumbers(value);
  }

  defaultMessage(): string {
    return '$property must contain at least two letters or numbers';
  }
}

export class AcceptPublicQuotationDto {
  @Transform(({ value }) => (typeof value === 'string' ? trimUnicodeSpaces(value) : value))
  @IsString()
  @Length(2, 100)
  @Validate(SafePlainTextConstraint)
  @Validate(MinTwoLettersOrNumbersConstraint)
  responderName!: string;
}

export class DeclinePublicQuotationDto {
  @Transform(({ value }) => (typeof value === 'string' ? trimUnicodeSpaces(value) : value))
  @IsString()
  @Length(2, 100)
  @Validate(SafePlainTextConstraint)
  @Validate(MinTwoLettersOrNumbersConstraint)
  responderName!: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') return value;
    const trimmed = trimUnicodeSpaces(value);
    return trimmed.length === 0 ? undefined : trimmed;
  })
  @IsString()
  @MaxLength(500)
  @Validate(SafePlainTextConstraint)
  reason?: string;
}

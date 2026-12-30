import { registerDecorator, type ValidationArguments, type ValidationOptions } from 'class-validator';
import {
  isSupportedCurrencyCode,
  isValidCountryCode,
  isValidIanaTimezone,
  UNSUPPORTED_HIGH_DECIMAL_CURRENCIES,
} from './reference-data.js';

const HIGH_DECIMAL_SET = new Set(UNSUPPORTED_HIGH_DECIMAL_CURRENCIES);

export function IsValidCountryCode(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidCountryCode',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isValidCountryCode(value);
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} must be a valid ISO 3166-1 alpha-2 country code`;
        },
      },
    });
  };
}

export function IsSupportedCurrencyCode(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isSupportedCurrencyCode',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isSupportedCurrencyCode(value);
        },
        defaultMessage(args: ValidationArguments) {
          if (typeof args.value === 'string' && HIGH_DECIMAL_SET.has(args.value)) {
            return `${args.property} "${args.value}" uses more than 2 decimal places and is not supported yet`;
          }
          return `${args.property} must be a supported ISO 4217 currency code`;
        },
      },
    });
  };
}

export function IsValidIanaTimezone(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidIanaTimezone',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isValidIanaTimezone(value);
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} must be a valid IANA time zone (e.g. UTC, America/New_York, Asia/Tokyo)`;
        },
      },
    });
  };
}

import { z } from 'zod'
import {
  COUNTRY_OPTIONS,
  CURRENCY_OPTIONS,
  isSupportedCurrencyCode,
  isValidCountryCode,
  isValidIanaTimezone,
} from '../../lib/intl.ts'

export { COUNTRY_OPTIONS, CURRENCY_OPTIONS }

export const createOrganizationSchema = z.object({
  name: z.string().min(1, 'Organization name is required'),
  countryCode: z
    .string()
    .refine((val) => isValidCountryCode(val), 'Select a valid country'),
  baseCurrency: z
    .string()
    .refine((val) => isSupportedCurrencyCode(val), 'Select a supported currency'),
  timezone: z
    .string()
    .refine((val) => isValidIanaTimezone(val), 'Select a valid time zone')
    .optional(),
})

export type CreateOrganizationValues = z.infer<typeof createOrganizationSchema>

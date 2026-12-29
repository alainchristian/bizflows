import { z } from 'zod'

export const createOrganizationSchema = z.object({
  name: z.string().min(1, 'Organization name is required'),
  countryCode: z.string().length(2, 'Select a country'),
  baseCurrency: z.string().length(3, 'Select a currency'),
})

export type CreateOrganizationValues = z.infer<typeof createOrganizationSchema>

// Curated country list (Rwanda first, then regional East/Central/Southern Africa
// and international markets). Nothing is preselected in forms.
export const COUNTRY_OPTIONS = [
  { code: 'RW', label: 'Rwanda' },
  { code: 'UG', label: 'Uganda' },
  { code: 'TZ', label: 'Tanzania' },
  { code: 'BI', label: 'Burundi' },
  { code: 'CD', label: 'Democratic Republic of the Congo' },
  { code: 'SS', label: 'South Sudan' },
  { code: 'ET', label: 'Ethiopia' },
  { code: 'ZM', label: 'Zambia' },
  { code: 'KE', label: 'Kenya' },
  { code: 'US', label: 'United States' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'CA', label: 'Canada' },
  { code: 'AU', label: 'Australia' },
  { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' },
  { code: 'ES', label: 'Spain' },
  { code: 'IT', label: 'Italy' },
  { code: 'NL', label: 'Netherlands' },
  { code: 'IE', label: 'Ireland' },
  { code: 'IN', label: 'India' },
  { code: 'SG', label: 'Singapore' },
  { code: 'AE', label: 'United Arab Emirates' },
  { code: 'ZA', label: 'South Africa' },
  { code: 'NG', label: 'Nigeria' },
]

export const CURRENCY_OPTIONS = [
  { code: 'RWF', label: 'RWF - Rwandan Franc' },
  { code: 'UGX', label: 'UGX - Ugandan Shilling' },
  { code: 'TZS', label: 'TZS - Tanzanian Shilling' },
  { code: 'BIF', label: 'BIF - Burundian Franc' },
  { code: 'CDF', label: 'CDF - Congolese Franc' },
  { code: 'SSP', label: 'SSP - South Sudanese Pound' },
  { code: 'ETB', label: 'ETB - Ethiopian Birr' },
  { code: 'ZMW', label: 'ZMW - Zambian Kwacha' },
  { code: 'KES', label: 'KES - Kenyan Shilling' },
  { code: 'USD', label: 'USD - US Dollar' },
  { code: 'GBP', label: 'GBP - British Pound' },
  { code: 'CAD', label: 'CAD - Canadian Dollar' },
  { code: 'AUD', label: 'AUD - Australian Dollar' },
  { code: 'EUR', label: 'EUR - Euro' },
  { code: 'INR', label: 'INR - Indian Rupee' },
  { code: 'SGD', label: 'SGD - Singapore Dollar' },
  { code: 'AED', label: 'AED - UAE Dirham' },
  { code: 'ZAR', label: 'ZAR - South African Rand' },
  { code: 'NGN', label: 'NGN - Nigerian Naira' },
]

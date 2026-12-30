import { z } from 'zod'
import {
  formatAmountInput,
  isSupportedCurrencyCode,
  parseAmountToMinor,
} from '../../lib/intl.ts'
import { optionalText } from '../../lib/zod-helpers.ts'

export const catalogItemFormSchema = z
  .object({
    name: z.string().min(1, 'Name is required'),
    description: optionalText(),
    type: z.enum(['product', 'service'], { message: 'Select a type' }),
    price: z.string().min(1, 'Price is required'),
    currencyCode: z
      .string()
      .refine((val) => isSupportedCurrencyCode(val), 'Select a supported currency'),
    sku: optionalText(),
    taxRuleId: z.string(),
  })
  .superRefine((data, ctx) => {
    if (!data.price.trim()) return
    const code = data.currencyCode || 'USD'
    try {
      const parsed = parseAmountToMinor(data.price, code)
      if (parsed === null || parsed < 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['price'],
          message: 'Enter a valid, non-negative price',
        })
      }
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        path: ['price'],
        message: err instanceof Error ? err.message : 'Enter a valid, non-negative price',
      })
    }
  })

export type CatalogItemFormValues = z.infer<typeof catalogItemFormSchema>

export function toPriceAmount(price: string, currencyCode = 'USD'): number {
  const parsed = parseAmountToMinor(price, currencyCode)
  if (parsed === null) {
    throw new Error('Price is required')
  }
  return parsed
}

export function fromPriceAmount(priceAmount: number, currencyCode = 'USD'): string {
  return formatAmountInput(priceAmount, currencyCode)
}

export function canManageCatalog(role: 'owner' | 'admin' | 'member' | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

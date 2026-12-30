import { z } from 'zod'
import { formatRateInput, parseRateToBasisPoints } from '../../lib/intl.ts'

export const taxRuleFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  // Entered as a localized decimal percentage string (e.g. "7.25" in en-US,
  // "7,25" in de-DE/fr-FR); converted to integer basis points at the API
  // boundary -- see backend/src/sales/tax-calculation.service.ts.
  rate: z
    .string()
    .min(1, 'Rate is required')
    .refine(
      (value) => {
        try {
          parseRateToBasisPoints(value)
          return true
        } catch {
          return false
        }
      },
      { message: 'Enter a rate between 0 and 100' },
    ),
  isInclusive: z.boolean(),
})

export type TaxRuleFormValues = z.infer<typeof taxRuleFormSchema>

export function toRateBasisPoints(rate: string, locale?: string): number {
  return parseRateToBasisPoints(rate, locale)
}

export function fromRateBasisPoints(rateBasisPoints: number, locale?: string): string {
  return formatRateInput(rateBasisPoints, locale)
}

/**
 * Mirrors backend/src/common/permissions/role-permissions.ts, purely to
 * decide what to show in the UI -- the backend's PermissionGuard is the
 * real enforcement (a Member who forged a request past this UI still gets
 * a 403, on view as well as create/manage for tax rules specifically).
 */
export function canManageTaxRules(role: 'owner' | 'admin' | 'member' | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

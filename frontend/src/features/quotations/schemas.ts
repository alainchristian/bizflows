import { z } from 'zod'
import { optionalText } from '../../lib/zod-helpers.ts'
import { lineItemFormSchema } from '../shared/line-items.ts'

export const quotationFormSchema = z.object({
  customerId: z.string().min(1, 'Select a customer'),
  currencyCode: z.string().length(3, 'Select a currency'),
  validUntil: optionalText(),
  notes: optionalText(),
  items: z.array(lineItemFormSchema).min(1, 'Add at least one line item'),
})

export type QuotationFormValues = z.infer<typeof quotationFormSchema>

/** Every role can create/send/manage quotations -- see backend/src/common/permissions/role-permissions.ts. */
export function canManageQuotations(_role: 'owner' | 'admin' | 'member' | undefined): boolean {
  return true
}

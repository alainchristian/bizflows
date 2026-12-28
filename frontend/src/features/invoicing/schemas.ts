import { z } from 'zod'
import { optionalText } from '../../lib/zod-helpers.ts'
import { lineItemFormSchema } from '../shared/line-items.ts'

export const invoiceFormSchema = z.object({
  customerId: z.string().min(1, 'Select a customer'),
  currencyCode: z.string().length(3, 'Select a currency'),
  dueDate: z.string().min(1, 'Due date is required'),
  notes: optionalText(),
  items: z.array(lineItemFormSchema).min(1, 'Add at least one line item'),
})

export type InvoiceFormValues = z.infer<typeof invoiceFormSchema>

/**
 * invoicing.invoices.{view,create,send} are open to every role;
 * invoicing.invoices.manage (void) and invoicing.credit_notes.create are
 * owner/admin-only -- mirrors backend/src/common/permissions/role-permissions.ts.
 */
export function canVoidInvoices(role: 'owner' | 'admin' | 'member' | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

export function canCreateCreditNotes(role: 'owner' | 'admin' | 'member' | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

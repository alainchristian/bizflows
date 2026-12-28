import { z } from 'zod'

/**
 * Shared between quotations and invoicing so `LineItemTable` (see
 * /docs/architecture/line-item-table-decision.md) can be generic over
 * either form's values -- both have this exact `items` shape, differing
 * only in their other top-level fields.
 */
export const lineItemFormSchema = z.object({
  catalogItemId: z.string().min(1, 'Select an item'),
  quantity: z
    .string()
    .min(1, 'Required')
    .refine((value) => Number.isInteger(Number(value)) && Number(value) >= 1, {
      message: 'Enter a whole number of at least 1',
    }),
})

export type LineItemRowValues = z.infer<typeof lineItemFormSchema>

export interface LineItemsFormValues {
  items: LineItemRowValues[]
}

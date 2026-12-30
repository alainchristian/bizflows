import { Button, Table, TextField } from '@radix-ui/themes'
import {
  Controller,
  useFieldArray,
  useFormContext,
  type FieldArrayPath,
  type FieldPath,
} from 'react-hook-form'
import type { CatalogItem } from '../features/catalog/api.ts'
import type { LineItemsFormValues } from '../features/shared/line-items.ts'
import { formatMoney } from '../lib/intl.ts'

export interface LineItemTableProps {
  catalogItems: CatalogItem[]
  currencyCode: string
  disabled?: boolean
}

export function LineItemTable<T extends LineItemsFormValues>({
  catalogItems,
  currencyCode,
  disabled = false,
}: LineItemTableProps) {
  const {
    control,
    register,
    watch,
    formState: { errors },
  } = useFormContext<T>()
  const { fields, append, remove } = useFieldArray({
    control,
    name: 'items' as FieldArrayPath<T>,
  })
  const watchedItems = watch('items' as FieldPath<T>) as LineItemsFormValues['items'] | undefined
  const itemErrors = errors.items as
    | {
        message?: string
        [index: number]: { catalogItemId?: { message?: string }; quantity?: { message?: string } }
      }
    | undefined

  const catalogItemById = new Map(catalogItems.map((item) => [item.id, item]))

  const lineAmount = (index: number): number | null => {
    const row = watchedItems?.[index]
    const catalogItem = row ? catalogItemById.get(row.catalogItemId) : undefined
    const quantity = row ? Number(row.quantity) : NaN
    if (!catalogItem || Number.isNaN(quantity)) return null
    return catalogItem.priceAmount * quantity
  }

  const subtotalPreview = fields.reduce((sum, _field, index) => sum + (lineAmount(index) ?? 0), 0)

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)]">
      <div className="overflow-x-auto">
        <Table.Root>
          <Table.Header>
            <Table.Row className="bg-[var(--bf-bg)]/80">
              <Table.ColumnHeaderCell>Item</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Qty</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Line amount</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell />
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {fields.map((field, index) => (
              <Table.Row key={field.id}>
                <Table.Cell>
                  <Controller
                    control={control}
                    name={`items.${index}.catalogItemId` as FieldPath<T>}
                    render={({ field: selectField }) => {
                      const currentValue = (selectField.value as string) ?? ''
                      const selectableItems = catalogItems.filter(
                        (item) => item.isActive || item.id === currentValue,
                      )
                      return (
                        <select
                          aria-label={`Line item ${index + 1}`}
                          className="h-9 min-w-48 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)] disabled:opacity-60"
                          value={currentValue}
                          onChange={selectField.onChange}
                          onBlur={selectField.onBlur}
                          name={selectField.name}
                          ref={selectField.ref}
                          disabled={disabled}
                        >
                          <option value="">Select an item</option>
                          {selectableItems.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({formatMoney(item.priceAmount, item.currencyCode)})
                            </option>
                          ))}
                        </select>
                      )
                    }}
                  />
                  {itemErrors?.[index]?.catalogItemId && (
                    <div className="mt-1 text-xs text-red-500">
                      {itemErrors[index]?.catalogItemId?.message}
                    </div>
                  )}
                </Table.Cell>
                <Table.Cell>
                  <TextField.Root
                    className="w-20"
                    inputMode="numeric"
                    disabled={disabled}
                    {...register(`items.${index}.quantity` as FieldPath<T>)}
                  />
                  {itemErrors?.[index]?.quantity && (
                    <div className="mt-1 text-xs text-red-500">
                      {itemErrors[index]?.quantity?.message}
                    </div>
                  )}
                </Table.Cell>
                <Table.Cell className="font-numeric text-sm text-[var(--bf-text)]">
                  {lineAmount(index) !== null
                    ? formatMoney(lineAmount(index)!, currencyCode)
                    : '—'}
                </Table.Cell>
                <Table.Cell>
                  {!disabled && (
                    <Button
                      type="button"
                      variant="soft"
                      color="red"
                      size="1"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1}
                    >
                      Remove
                    </Button>
                  )}
                </Table.Cell>
              </Table.Row>
            ))}
            <Table.Row className="bg-[var(--bf-bg)]/50">
              <Table.Cell colSpan={2} />
              <Table.Cell className="font-numeric text-sm font-medium text-[var(--bf-text)]">
                Subtotal (preview): {formatMoney(subtotalPreview, currencyCode)}
              </Table.Cell>
              <Table.Cell />
            </Table.Row>
          </Table.Body>
        </Table.Root>
      </div>

      {typeof itemErrors?.message === 'string' && (
        <div className="px-4 pt-2 text-xs text-red-500">{itemErrors.message}</div>
      )}

      {!disabled && (
        <div className="border-t border-[var(--bf-border)] bg-[var(--bf-bg)]/40 px-4 py-3">
          <Button
            type="button"
            variant="soft"
            onClick={() => append({ catalogItemId: '', quantity: '1' } as never)}
          >
            Add line
          </Button>
        </div>
      )}
    </div>
  )
}

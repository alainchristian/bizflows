# Line-item editing: dedicated `LineItemTable`, not an extended `DataTable`

Flagged as an open question after Step 5 (`DataTable.tsx`'s own doc
comment names quotations as the screen that would need to resolve it).
Decided in Step 8, building the quotation builder's line-item editor.

## The decision

A new, dedicated `frontend/src/components/LineItemTable.tsx`, not
editable-cell support bolted onto `DataTable`.

## Why not extend `DataTable`

`DataTable` is a thin wrapper around TanStack Table's **read-model**
primitives: sorting, global-text filtering, and pagination over a `data:
T[]` array the caller owns and re-renders wholesale on every change. That
shape fits every screen it's used for so far (leads, customers, catalog,
tax rules, quotations *list*) -- a list you browse, search, and click into.

A quotation/invoice line-item editor is a different shape entirely:

- **The data source is form state, not a query result.** Line items live
  in `react-hook-form`'s `useFieldArray`, which owns each row's identity
  (a stable `field.id` for React's `key`, independent of array index) and
  gives array-mutation methods (`append`/`remove`/`update`) that a plain
  `data: T[]` prop can't express. Forcing this through `DataTable` would
  mean reconstructing `useFieldArray`'s bookkeeping alongside it, not
  instead of it.
- **Every visible cell is an input, not a rendered value.** A catalog-item
  picker, a quantity field, a remove button, on every row, always -- there
  is no "read mode" for a line-item row the way there is for a catalog
  list row.
- **A quotation has 1-20 lines, never paginated or globally text-searched.**
  `DataTable`'s pagination and fuzzy global-filter machinery is dead
  weight here; a plain mapped array of rows is simpler and cheaper than
  wiring `getPaginationRowModel`/`getFilteredRowModel` and then hiding
  their controls.
- **A footer aggregation row** (subtotal/tax/total) has no equivalent
  concept in `DataTable`'s header/body/pagination-footer structure --
  it would need a new prop and a new rendering branch that only this one
  screen ever uses.

Retrofitting all of that into `DataTable`'s `ColumnDef.cell` callbacks
(passing mutation callbacks through column definitions, disabling
sorting/pagination/filtering per-instance, inventing a footer-row prop)
would leave `DataTable` more complex for every one of its existing
read-only callers, to serve a data-flow model it was never built for.

## What `LineItemTable` actually is

A small, purpose-built component: one row per `useFieldArray` field, an
Autocomplete-style catalog-item picker + quantity `<input>` + remove
button per row, an "Add line" control, and a footer row driven by
whatever running subtotal the parent computes (a plain client-side
`unitPrice * quantity` sum for immediate feedback -- **not** a
reimplementation of `TaxCalculationService`'s tax math; the authoritative
subtotal/tax/total always come back from the API response after
create/update, per CLAUDE.md's "tax/total calculations live in one
shared service" rule). It renders plain HTML table markup + Radix
primitives directly, with no TanStack Table dependency at all.

## Reuse in Step 9 -- what actually needed to change

The invoice builder reuses `LineItemTable`'s markup, footer pattern, and
catalog-item-picker-plus-quantity row shape entirely unchanged. One real
change was needed, though: the component was originally hardcoded to
`useFormContext<QuotationFormValues>()`, which made it uncallable from any
other form. It's now generic:

```tsx
export interface LineItemRowValues {
  catalogItemId: string
  quantity: string
}
export interface LineItemsFormValues {
  items: LineItemRowValues[]
}

export function LineItemTable<T extends LineItemsFormValues>({ ... }: LineItemTableProps<T>) {
  const { control, register, watch, formState } = useFormContext<T>()
  const { fields, append, remove } = useFieldArray({ control, name: 'items' as Path<T> })
  ...
}
```

`QuotationFormValues` and `InvoiceFormValues` both satisfy
`LineItemsFormValues` (each has its own other top-level fields --
`validUntil`/`notes` vs. `dueDate`/`notes` -- but an identical `items`
shape), so both builder pages pass their own form's type parameter through
and get full type safety on `register`/`watch` for their own fields, while
`LineItemTable` only ever touches the common `items` shape. This is
exactly the reuse the Step 8 write-up anticipated (the reason to resolve
this decision before Step 9, not under its time pressure) -- it just
needed one targeted generalization, not a rewrite, to actually deliver it.

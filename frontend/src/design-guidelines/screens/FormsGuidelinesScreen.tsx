import { Button, Callout, Select, TextArea, TextField } from '@radix-ui/themes'
import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'

export function FormsGuidelinesScreen() {
  const [name, setName] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const hasError = submitted && name.trim().length === 0

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screen 05 · Data Entry"
        title="Forms & Data Entry Guidelines"
        description="Logical field grouping, clear required markers, inline assistance, side drawers for quick entry, and confirmation dialogs for destructive actions."
        actions={
          <>
            <Button variant="outline" color="gray" onClick={() => setDrawerOpen(true)}>
              Quick Drawer Form
            </Button>
            <Button color="red" variant="soft" onClick={() => setConfirmOpen(true)}>
              Destructive Action
            </Button>
          </>
        }
      />

      <form
        className="bf-card max-w-3xl divide-y divide-[var(--bf-border)]"
        onSubmit={(e) => {
          e.preventDefault()
          setSubmitted(true)
        }}
      >
        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
          <div className="md:col-span-4">
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Client Details</h2>
            <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
              Basic identification printed on quotations and tax invoices.
            </p>
          </div>
          <div className="space-y-4 md:col-span-8">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
              <span>
                Customer Name <span className="text-[var(--bf-danger)]">*</span>
              </span>
              <TextField.Root
                placeholder="Northwind Architecture Studio"
                value={name}
                onChange={(e) => setName(e.target.value)}
                color={hasError ? 'red' : undefined}
              />
              {hasError ? (
                <span className="text-xs font-normal text-[var(--bf-danger)]">
                  Customer name is required.
                </span>
              ) : (
                <span className="text-xs font-normal text-[var(--bf-text-muted)]">
                  Use the legal entity name as it should appear on invoices.
                </span>
              )}
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Billing Currency
                <Select.Root defaultValue="USD">
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="USD">USD — US Dollar</Select.Item>
                    <Select.Item value="EUR">EUR — Euro</Select.Item>
                  </Select.Content>
                </Select.Root>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Payment Terms
                <Select.Root defaultValue="net14">
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="net14">Net 14 days</Select.Item>
                    <Select.Item value="net30">Net 30 days</Select.Item>
                  </Select.Content>
                </Select.Root>
              </label>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
          <div className="md:col-span-4">
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Billing Notes</h2>
            <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
              Optional internal or invoice-footer instructions.
            </p>
          </div>
          <div className="md:col-span-8">
            <TextArea placeholder="Wire instructions or project reference..." rows={3} />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 bg-[var(--bf-bg)]/50 px-6 py-4">
          {submitted && !hasError ? (
            <Callout.Root color="green" size="1">
              <Callout.Text>Validation passed — ready to save.</Callout.Text>
            </Callout.Root>
          ) : (
            <span className="text-xs text-[var(--bf-text-muted)]">
              Required fields are marked with *
            </span>
          )}
          <div className="flex gap-2.5">
            <Button type="button" variant="outline" color="gray" onClick={() => setSubmitted(false)}>
              Reset
            </Button>
            <Button type="submit">Validate & Save</Button>
          </div>
        </div>
      </form>

      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        eyebrow="Quick Entry"
        title="Add Contact"
        description="Side drawers keep users anchored in context for single-entity creation."
      >
        <div className="space-y-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium">
            Full name
            <TextField.Root placeholder="Jane Prospect" />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium">
            Email
            <TextField.Root type="email" placeholder="jane@northwind.studio" />
          </label>
          <Button onClick={() => setDrawerOpen(false)}>Save contact</Button>
        </div>
      </SlideOver>

      <ConfirmDialog
        open={confirmOpen}
        title="Delete draft record?"
        description="Destructive operations always require explicit confirmation with clear consequences."
        confirmLabel="Confirm delete"
        destructive
        onConfirm={() => setConfirmOpen(false)}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}

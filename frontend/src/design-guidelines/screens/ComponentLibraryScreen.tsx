import { Button, Callout, Checkbox, Select, Switch, Tabs, TextField, Tooltip } from '@radix-ui/themes'
import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { IconDownload, IconPlus, IconSearch } from '../../components/Icons.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { StatusBadge } from '../../components/StatusBadge.tsx'

export function ComponentLibraryScreen() {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [radio, setRadio] = useState('exclusive')
  const [switched, setSwitched] = useState(true)

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Screen 02 · Primitives"
        title="Component Library"
        description="Interactive BizFlow UI components across default, hover, focus, disabled, loading, error, and success states."
      />

      {/* Buttons */}
      <section className="bf-card space-y-5 p-6">
        <h2 className="text-sm font-semibold text-[var(--bf-text)]">Buttons & States</h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary action</Button>
          <Button variant="soft">Secondary soft</Button>
          <Button variant="outline" color="gray">
            Outline
          </Button>
          <Button variant="ghost" color="gray">
            Ghost
          </Button>
          <Button color="red">Destructive</Button>
          <Button disabled>Disabled</Button>
          <Button loading>Loading</Button>
          <Tooltip content="Export CSV">
            <Button variant="outline" color="gray" aria-label="Export">
              <IconDownload className="h-4 w-4" />
            </Button>
          </Tooltip>
          <Button>
            <IconPlus className="h-4 w-4" /> New invoice
          </Button>
        </div>
      </section>

      {/* Inputs, Selects, Date & Search */}
      <section className="bf-card space-y-5 p-6">
        <h2 className="text-sm font-semibold text-[var(--bf-text)]">Inputs & Field States</h2>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Default text input
            <TextField.Root placeholder="Northwind Studio LLC" />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Search input
            <TextField.Root placeholder="Search by invoice or customer...">
              <TextField.Slot>
                <IconSearch className="h-3.5 w-3.5 text-[var(--bf-text-muted)]" />
              </TextField.Slot>
            </TextField.Root>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Select field
            <Select.Root defaultValue="USD">
              <Select.Trigger />
              <Select.Content>
                <Select.Item value="USD">USD — US Dollar</Select.Item>
                <Select.Item value="EUR">EUR — Euro</Select.Item>
                <Select.Item value="GBP">GBP — British Pound</Select.Item>
              </Select.Content>
            </Select.Root>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Date picker
            <TextField.Root type="date" defaultValue="2026-12-28" />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Error state
            <TextField.Root color="red" defaultValue="invalid-email" />
            <span className="text-xs font-normal text-[var(--bf-danger)]">
              Enter a valid email address
            </span>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Disabled field
            <TextField.Root disabled defaultValue="INV-0042 (Locked)" />
          </label>
        </div>
      </section>

      {/* Selection Controls & Badges */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="bf-card space-y-4 p-6">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Selection Controls</h2>
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <label className="flex items-center gap-2">
              <Checkbox defaultChecked /> Tax inclusive
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={switched} onCheckedChange={setSwitched} /> Auto-overdue check
            </label>
          </div>
          <div className="flex gap-4 pt-1 text-sm">
            {['exclusive', 'inclusive'].map((opt) => (
              <label key={opt} className="flex cursor-pointer items-center gap-2 capitalize">
                <input
                  type="radio"
                  name="tax-mode"
                  checked={radio === opt}
                  onChange={() => setRadio(opt)}
                  className="accent-[var(--bf-brand)]"
                />
                {opt}
              </label>
            ))}
          </div>
        </section>

        <section className="bf-card space-y-4 p-6">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Status Badges & Progress</h2>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone="neutral">Draft</StatusBadge>
            <StatusBadge tone="brand">Sent</StatusBadge>
            <StatusBadge tone="success">Paid</StatusBadge>
            <StatusBadge tone="warning">Partially paid</StatusBadge>
            <StatusBadge tone="danger">Overdue</StatusBadge>
            <StatusBadge tone="info">Qualified</StatusBadge>
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--bf-text-secondary)]">Collection progress</span>
              <span className="font-numeric font-medium">74.7%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bf-bg-subtle)]">
              <div className="h-full w-[74.7%] rounded-full bg-[var(--bf-brand)]" />
            </div>
          </div>
        </section>
      </div>

      {/* Tabs, Breadcrumbs, Notifications, Overlays */}
      <section className="bf-card space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">
              Tabs, Breadcrumbs, Overlays & Notifications
            </h2>
            <nav aria-label="Breadcrumb" className="mt-2 flex items-center gap-1.5 text-xs text-[var(--bf-text-muted)]">
              <span>Sales</span>
              <span>/</span>
              <span>Invoices</span>
              <span>/</span>
              <span className="font-medium text-[var(--bf-text)]">INV-0042</span>
            </nav>
          </div>
          <div className="flex gap-2.5">
            <Button variant="outline" color="gray" onClick={() => setDrawerOpen(true)}>
              Open Drawer
            </Button>
            <Button color="red" variant="soft" onClick={() => setDialogOpen(true)}>
              Open Confirm Dialog
            </Button>
          </div>
        </div>

        <Tabs.Root defaultValue="all">
          <Tabs.List>
            <Tabs.Trigger value="all">All records</Tabs.Trigger>
            <Tabs.Trigger value="sent">Sent</Tabs.Trigger>
            <Tabs.Trigger value="overdue">Overdue</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="all" className="pt-3 text-sm text-[var(--bf-text-secondary)]">
            Tabs provide fast contextual switching without forcing a page reload.
          </Tabs.Content>
          <Tabs.Content value="sent" className="pt-3 text-sm text-[var(--bf-text-secondary)]">
            Showing sent documents awaiting client response or payment.
          </Tabs.Content>
          <Tabs.Content value="overdue" className="pt-3 text-sm text-[var(--bf-text-secondary)]">
            Showing invoices past their due date.
          </Tabs.Content>
        </Tabs.Root>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Callout.Root color="green">
            <Callout.Text>Invoice INV-0042 was sent to billing@northwind.studio.</Callout.Text>
          </Callout.Root>
          <Callout.Root color="red">
            <Callout.Text>Unable to void invoice — already marked as paid.</Callout.Text>
          </Callout.Root>
        </div>
      </section>

      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        eyebrow="Overlay Pattern"
        title="Quick Create Drawer"
        description="Use side drawers for focused create/edit operations so the underlying table remains visible."
      >
        <p className="text-sm text-[var(--bf-text-secondary)]">
          Press <kbd className="font-numeric rounded border border-[var(--bf-border)] px-1.5 py-0.5 text-xs">ESC</kbd> or click outside to dismiss.
        </p>
      </SlideOver>

      <ConfirmDialog
        open={dialogOpen}
        title="Void Invoice INV-0042?"
        description="This action permanently marks the invoice as void and writes an immutable entry to the audit log. It cannot be undone."
        confirmLabel="Void invoice"
        destructive
        onConfirm={() => setDialogOpen(false)}
        onCancel={() => setDialogOpen(false)}
      />
    </div>
  )
}

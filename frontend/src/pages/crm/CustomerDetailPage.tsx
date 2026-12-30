import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { StatusBadge } from '../../components/StatusBadge.tsx'
import {
  addCustomerContact,
  addCustomerNote,
  getCustomer,
  updateCustomer,
} from '../../features/crm/api.ts'
import {
  addContactSchema,
  customerFormSchema,
  type AddContactValues,
  type CustomerFormValues,
} from '../../features/crm/schemas.ts'
import { listInvoices } from '../../features/invoicing/api.ts'
import { getCurrentOrganization } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { listQuotations } from '../../features/quotations/api.ts'
import { ApiError } from '../../lib/api.ts'
import { formatDateTimeInBusinessTimezone, formatMoney } from '../../lib/intl.ts'
import { formatReportLabel } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const addNoteSchema = z.object({
  body: z.string().min(1, 'Note cannot be empty'),
})
type AddNoteValues = z.infer<typeof addNoteSchema>

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [showEdit, setShowEdit] = useState(false)

  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const { data: customer, isLoading } = useQuery({
    queryKey: ['crm', 'customers', 'detail', id],
    queryFn: () => getCustomer(id!),
  })
  const { data: allInvoices } = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
    enabled: currentOrganizationId !== null,
  })
  const { data: allQuotations } = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
    enabled: currentOrganizationId !== null,
  })

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['crm', 'customers', 'detail', id] })

  const noteMutation = useMutation({
    mutationFn: (body: string) => addCustomerNote(id!, body),
    onSuccess: () => {
      invalidate()
      resetNote()
    },
  })
  const contactMutation = useMutation({
    mutationFn: (input: AddContactValues) => addCustomerContact(id!, input),
    onSuccess: () => {
      invalidate()
      resetContact()
    },
  })
  const editMutation = useMutation({
    mutationFn: (values: CustomerFormValues) =>
      updateCustomer(id!, {
        name: values.name,
        email: values.email ?? null,
        phone: values.phone ?? null,
      }),
    onSuccess: () => {
      invalidate()
      queryClient.invalidateQueries({ queryKey: ['crm', 'customers', currentOrganizationId] })
      setShowEdit(false)
    },
  })

  const {
    register: registerEdit,
    handleSubmit: handleEditSubmit,
    reset: resetEdit,
    formState: { errors: editErrors },
  } = useForm<CustomerFormValues>({ resolver: zodResolver(customerFormSchema) })

  const {
    register: registerNote,
    handleSubmit: handleNoteSubmit,
    reset: resetNote,
    formState: { errors: noteErrors },
  } = useForm<AddNoteValues>({ resolver: zodResolver(addNoteSchema) })

  const {
    register: registerContact,
    handleSubmit: handleContactSubmit,
    reset: resetContact,
    formState: { errors: contactErrors },
  } = useForm<AddContactValues>({ resolver: zodResolver(addContactSchema) })

  if (isLoading) return <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>
  if (!customer) return null

  const customerInvoices = (allInvoices ?? []).filter((inv) => inv.customerId === customer.id)
  const customerQuotations = (allQuotations ?? []).filter((q) => q.customerId === customer.id)

  return (
    <div className="space-y-6">
      <div className="text-xs text-[var(--bf-text-muted)]">
        <Link to="/crm/customers" className="hover:text-[var(--bf-text)]">
          ← Customers
        </Link>
      </div>

      <PageHeader
        eyebrow="Customer Profile"
        title={customer.name}
        description={`${customer.email ?? 'No email'} · ${customer.phone ?? 'No phone'}`}
        actions={
          <Button
            variant="soft"
            disabled={!canWrite}
            title={writeDisabledReason}
            onClick={() => {
              resetEdit({
                name: customer.name,
                email: customer.email ?? '',
                phone: customer.phone ?? '',
              })
              editMutation.reset()
              setShowEdit(true)
            }}
          >
            Edit
          </Button>
        }
      />

      <SlideOver
        open={showEdit}
        onClose={() => setShowEdit(false)}
        eyebrow="CRM · Edit"
        title="Edit customer"
        description="Update client name or contact details. Already-issued PDFs are not changed."
      >
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={handleEditSubmit((values) => {
            if (!canWrite) return
            editMutation.mutate(values)
          })}
        >
          {editMutation.isError && (
            <Callout.Root color="red" role="alert">
              <Callout.Text>
                {editMutation.error instanceof ApiError
                  ? editMutation.error.message
                  : 'Something went wrong. Please try again.'}
              </Callout.Text>
            </Callout.Root>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Name
            <TextField.Root {...registerEdit('name')} />
            {editErrors.name && (
              <span className="text-xs font-normal text-red-600">{editErrors.name.message}</span>
            )}
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Email
            <TextField.Root
              type="email"
              placeholder="Leave blank to clear"
              {...registerEdit('email')}
            />
            {editErrors.email && (
              <span className="text-xs font-normal text-red-600">{editErrors.email.message}</span>
            )}
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Phone
            <TextField.Root placeholder="Leave blank to clear" {...registerEdit('phone')} />
            {editErrors.phone && (
              <span className="text-xs font-normal text-red-600">{editErrors.phone.message}</span>
            )}
          </label>

          <div className="mt-2 flex items-center gap-3 border-t border-[var(--bf-border)] pt-4">
            <Button
              type="submit"
              disabled={editMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              {editMutation.isPending ? 'Saving...' : 'Save changes'}
            </Button>
            <Button
              type="button"
              variant="outline"
              color="gray"
              onClick={() => setShowEdit(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Related Quotations & Invoices */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="bf-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--bf-border)] px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
              Related Invoices ({customerInvoices.length})
            </h2>
            {canWrite ? (
              <Link to="/invoices/new" className="text-xs font-medium text-[var(--bf-brand)] hover:underline">
                + New
              </Link>
            ) : (
              <button
                type="button"
                disabled
                title={writeDisabledReason}
                className="cursor-not-allowed text-xs font-medium text-[var(--bf-text-muted)] opacity-60"
              >
                + New
              </button>
            )}
          </div>
          {customerInvoices.length === 0 ? (
            <p className="p-5 text-sm text-[var(--bf-text-muted)]">No invoices for this customer.</p>
          ) : (
            <ul className="divide-y divide-[var(--bf-border)]">
              {customerInvoices.map((inv) => (
                <li key={inv.id}>
                  <Link
                    to={`/invoices/${inv.id}`}
                    className="flex items-center justify-between px-5 py-3 text-sm hover:bg-[var(--bf-surface-hover)]"
                  >
                    <span className="font-numeric font-medium">
                      {inv.numberPrefix}
                      {String(inv.number).padStart(4, '0')}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <StatusBadge tone={inv.status === 'overdue' ? 'danger' : inv.status === 'paid' ? 'success' : 'brand'}>
                        {formatReportLabel(inv.status)}
                      </StatusBadge>
                      <span className="font-numeric text-xs">
                        {formatMoney(inv.totalAmount, inv.currencyCode)}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bf-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--bf-border)] px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
              Related Quotations ({customerQuotations.length})
            </h2>
            {canWrite ? (
              <Link to="/quotations/new" className="text-xs font-medium text-[var(--bf-brand)] hover:underline">
                + New
              </Link>
            ) : (
              <button
                type="button"
                disabled
                title={writeDisabledReason}
                className="cursor-not-allowed text-xs font-medium text-[var(--bf-text-muted)] opacity-60"
              >
                + New
              </button>
            )}
          </div>
          {customerQuotations.length === 0 ? (
            <p className="p-5 text-sm text-[var(--bf-text-muted)]">No quotations for this customer.</p>
          ) : (
            <ul className="divide-y divide-[var(--bf-border)]">
              {customerQuotations.map((q) => (
                <li key={q.id}>
                  <Link
                    to={`/quotations/${q.id}`}
                    className="flex items-center justify-between px-5 py-3 text-sm hover:bg-[var(--bf-surface-hover)]"
                  >
                    <span className="font-numeric font-medium">
                      Q-{String(q.number).padStart(4, '0')}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <StatusBadge tone={q.status === 'accepted' ? 'success' : 'neutral'}>
                        {formatReportLabel(q.status)}
                      </StatusBadge>
                      <span className="font-numeric text-xs">
                        {formatMoney(q.totalAmount, q.currencyCode)}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Contacts & Notes */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="bf-card p-6">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Contacts</h2>
          {customer.contacts.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--bf-text-muted)]">No contacts yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--bf-border)]">
              {customer.contacts.map((contact) => (
                <li key={contact.id} className="py-2.5 text-sm">
                  <span className="font-medium text-[var(--bf-text)]">{contact.fullName}</span>
                  {contact.email && (
                    <span className="text-[var(--bf-text-secondary)]"> · {contact.email}</span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form
            className="mt-5 flex flex-col gap-3 border-t border-[var(--bf-border)] pt-5"
            onSubmit={handleContactSubmit((values) => contactMutation.mutate(values))}
          >
            {contactMutation.isError && (
              <Callout.Root color="red">
                <Callout.Text>
                  {contactMutation.error instanceof ApiError
                    ? contactMutation.error.message
                    : 'Something went wrong.'}
                </Callout.Text>
              </Callout.Root>
            )}
            <TextField.Root
              placeholder="Contact name"
              disabled={!canWrite}
              {...registerContact('fullName')}
            />
            {contactErrors.fullName && (
              <span className="text-xs text-[var(--bf-danger)]">
                {contactErrors.fullName.message}
              </span>
            )}
            <TextField.Root
              type="email"
              placeholder="Contact email (optional)"
              disabled={!canWrite}
              {...registerContact('email')}
            />
            <Button
              type="submit"
              size="2"
              className="w-fit"
              disabled={contactMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              Add contact
            </Button>
            {writeDisabledReason && (
              <p className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</p>
            )}
          </form>
        </section>

        <section className="bf-card p-6">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Activity Notes</h2>
          {customer.notes.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--bf-text-muted)]">No notes yet.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-3">
              {customer.notes.map((note) => (
                <li
                  key={note.id}
                  className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-3.5 text-sm"
                >
                  <p className="leading-relaxed text-[var(--bf-text)]">{note.body}</p>
                  <p className="font-numeric mt-1.5 text-[11px] text-[var(--bf-text-muted)]">
                    {formatDateTimeInBusinessTimezone(note.createdAt, organization?.timezone)}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <form
            className="mt-5 flex flex-col gap-3 border-t border-[var(--bf-border)] pt-5"
            onSubmit={handleNoteSubmit((values) => noteMutation.mutate(values.body))}
          >
            {noteMutation.isError && (
              <Callout.Root color="red">
                <Callout.Text>
                  {noteMutation.error instanceof ApiError
                    ? noteMutation.error.message
                    : 'Something went wrong.'}
                </Callout.Text>
              </Callout.Root>
            )}
            <textarea
              className="rounded-md border border-[var(--bf-border-strong)] bg-[var(--bf-surface)] p-2.5 text-sm text-[var(--bf-text)] outline-none focus:border-[var(--bf-brand)] disabled:cursor-not-allowed disabled:opacity-60"
              rows={3}
              placeholder="Add a note..."
              disabled={!canWrite}
              {...registerNote('body')}
            />
            {noteErrors.body && (
              <span className="text-xs text-[var(--bf-danger)]">{noteErrors.body.message}</span>
            )}
            <Button
              type="submit"
              size="2"
              className="w-fit"
              disabled={noteMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              Add note
            </Button>
            {writeDisabledReason && (
              <p className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</p>
            )}
          </form>
        </section>
      </div>
    </div>
  )
}

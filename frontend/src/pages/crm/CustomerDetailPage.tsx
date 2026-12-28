import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { PageHeader } from '../../components/PageHeader.tsx'
import { addCustomerContact, addCustomerNote, getCustomer } from '../../features/crm/api.ts'
import { addContactSchema, type AddContactValues } from '../../features/crm/schemas.ts'
import { ApiError } from '../../lib/api.ts'

const addNoteSchema = z.object({
  body: z.string().min(1, 'Note cannot be empty'),
})
type AddNoteValues = z.infer<typeof addNoteSchema>

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()

  const { data: customer, isLoading } = useQuery({
    queryKey: ['crm', 'customers', 'detail', id],
    queryFn: () => getCustomer(id!),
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

  if (isLoading) return <p className="text-sm text-[var(--color-ink-muted)]">Loading...</p>
  if (!customer) return null

  return (
    <div className="space-y-6">
      <div className="text-xs text-[var(--color-ink-muted)]">
        <Link to="/crm/customers" className="hover:text-[var(--color-ink)]">
          ← Customers
        </Link>
      </div>

      <PageHeader
        eyebrow="Customer record"
        title={customer.name}
        description={`${customer.email ?? 'No email'} · ${customer.phone ?? 'No phone'}`}
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6">
          <h2 className="text-base font-semibold text-[var(--color-ink)]">Contacts</h2>
          {customer.contacts.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--color-ink-muted)]">No contacts yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--color-hairline)]">
              {customer.contacts.map((contact) => (
                <li key={contact.id} className="py-2.5 text-sm text-[var(--color-ink)]">
                  <span className="font-medium">{contact.fullName}</span>
                  {contact.email && (
                    <span className="text-[var(--color-ink-secondary)]"> · {contact.email}</span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form
            className="mt-5 flex flex-col gap-3 border-t border-[var(--color-hairline)] pt-5"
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
            <TextField.Root placeholder="Contact name" {...registerContact('fullName')} />
            {contactErrors.fullName && (
              <span className="text-xs text-red-600">{contactErrors.fullName.message}</span>
            )}
            <TextField.Root
              type="email"
              placeholder="Contact email (optional)"
              {...registerContact('email')}
            />
            <Button type="submit" size="2" className="w-fit" disabled={contactMutation.isPending}>
              Add contact
            </Button>
          </form>
        </section>

        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6">
          <h2 className="text-base font-semibold text-[var(--color-ink)]">Notes</h2>
          {customer.notes.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--color-ink-muted)]">No notes yet.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-3">
              {customer.notes.map((note) => (
                <li
                  key={note.id}
                  className="border border-[var(--color-hairline)] bg-[var(--color-paper)]/60 p-3.5 text-sm text-[var(--color-ink)]"
                >
                  <p className="leading-relaxed">{note.body}</p>
                  <p className="font-numeric mt-1.5 text-[11px] text-[var(--color-ink-muted)]">
                    {new Date(note.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <form
            className="mt-5 flex flex-col gap-3 border-t border-[var(--color-hairline)] pt-5"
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
              className="border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] p-2.5 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-pine)]"
              rows={3}
              placeholder="Add a note..."
              {...registerNote('body')}
            />
            {noteErrors.body && (
              <span className="text-xs text-red-600">{noteErrors.body.message}</span>
            )}
            <Button type="submit" size="2" className="w-fit" disabled={noteMutation.isPending}>
              Add note
            </Button>
          </form>
        </section>
      </div>
    </div>
  )
}

# Invoicing (Step 9)

Read this alongside `docs/architecture/tax-engine.md` (snapshot pattern) and
`docs/architecture/document-generation-and-delivery.md` (PDF/storage/email,
built in Step 8 and reused here unchanged) and
`docs/architecture/scheduled-jobs.md` (the overdue-invoice job, and the
system-role pattern every future job reuses).

## Invoice numbering: a locked counter row, not `MAX(number)+1`

**Explicitly confirmed per the Step 9 kickoff question:** invoice numbers
are reserved via `SELECT ... FOR UPDATE` (a row lock) on
`organization_settings.invoice_number_next`, not quotations' `MAX(number)+1`
scan.

Quotations (Step 8) compute a number as `MAX(number) + 1` over the
existing rows and rely on a unique `(organization_id, number)` index to
*catch* a collision after the fact -- which means two concurrent requests
creating a quotation for the same org can both compute the same `MAX+1`,
and one of them fails with a raw constraint-violation error rather than
succeeding with the next number. That was flagged as an acceptable
MVP-scale tradeoff at the time (see the comment on
`QuotationsRepository.nextNumber`) but is a real latent bug under real
concurrency, and this step's kickoff question asked for the invoice
mechanism to be explicit and proven safe -- so invoicing does not repeat it.

**The mechanism** (`OrganizationSettingsRepository.reserveNextInvoiceNumber`):

```sql
SELECT * FROM organization_settings WHERE organization_id = :id FOR UPDATE;
UPDATE organization_settings SET invoice_number_next = invoice_number_next + 1 WHERE id = :settingsId;
```

`organization_settings` already carried `invoice_number_next` (and
`invoice_number_prefix`) since Step 3 -- exactly the counter row this
needs, with no new table. The critical property: **every request already
runs inside its own database transaction**, opened by
`TenantContextMiddleware` and committed only after the handler returns
(see `docs/multi-tenancy/tenant-isolation.md`). `SELECT ... FOR UPDATE`
inside that existing transaction means a second, concurrent request
reserving a number for the *same* organization genuinely blocks at the
database until the first commits -- then reads the already-incremented
value. This isn't a new locking primitive bolted on; it's the
per-request-transaction architecture that was already there, used for
what it's already good at.

`.setLock('pessimistic_write')` requires TypeORM's `.createQueryBuilder()`,
which `TenantScopedRepository` deliberately doesn't expose (CLAUDE.md rule
3) -- `reserveNextInvoiceNumber` scopes it by hand via
`tenantContextStore.getRepository()` + an explicit `organizationId` match,
exactly as that rule prescribes.

**Proven, not just asserted:** `invoicing.e2e-spec.ts`'s "Invoice numbering
is concurrency-safe" test fires 15 genuinely concurrent `POST
/invoicing/invoices` requests for the same organization (built as an array
of un-awaited request promises, then `Promise.all` -- the same interleaving
technique as `tenant-isolation.e2e-spec.ts`'s "Concurrent requests" block)
and asserts the resulting `number`s are exactly `{1..15}`: no collisions,
no gaps.

Credit notes reuse the identical mechanism against their own
`credit_note_number_next` column (`reserveNextCreditNoteNumber`) -- no
configurable prefix for credit notes, since that wasn't asked for and
would expand the settings API surface for a much rarer document.

**A quotation-numbering backport is recommended but out of this step's
scope** -- `QuotationsRepository.nextNumber` still has the weaker
`MAX(number)+1` behavior. Worth fixing with the same mechanism when
quotations are next touched.

## Status lifecycle

`draft -> sent -> partially_paid/paid/overdue`, plus `void` reachable from
every non-paid, non-terminal state. See
`invoice-status.state-machine.ts`'s doc comment for the full transition
table and reasoning -- in particular, why a **paid invoice is never
voided** (a credit note is the correct instrument for correcting one) and
why `partially_paid`/`paid` transitions are modeled now with no real
trigger yet (Step 10's payments module owns calling them; the state
machine is ready for it without needing to be revisited).

## Quotation -> invoice conversion is idempotent, and copies rather than recomputes

`InvoicesService.convertFromQuotation`:

1. Looks up whether this quotation already has an invoice
   (`InvoicesRepository.findByQuotationId`). If so, **returns that
   invoice** rather than creating a second one -- idempotent in the
   friendliest sense (repeating the call gives the same successful
   result, not an error to handle). A unique index on
   `invoices.quotation_id` (`WHERE quotation_id IS NOT NULL`) enforces
   this at the database layer too, not just via the lookup-first check.
2. Reads the quotation via `QuotationsService.findDetailById` (a
   cross-module call through the service, per CLAUDE.md rule 1 -- never
   `QuotationsRepository` directly) and requires `status === accepted`.
3. Copies each quotation item's already-snapshotted fields
   (`unitPriceAmount`, `taxRuleId/Name/RateBasisPoints/IsInclusive`,
   `lineTaxableAmount/lineTaxAmount/lineTotalAmount`) straight onto a new
   invoice item -- **no** call to `CatalogItemsService`, `TaxRulesService`,
   or `TaxCalculationService`. `invoices.service.spec.ts`'s conversion
   test asserts those services are never even called. This is the same
   "snapshot, don't recompute" discipline as creation, just carried one
   step further: a quotation's numbers were already fixed at its own
   creation time, and conversion must not let them drift even if the
   underlying catalog/tax data has changed since the quote was accepted.

## Credit notes: a distinct document, never a mutation

A `credit_notes` row (`invoice_id`, its own sequential `number`, `amount`,
`reason`) referencing an invoice -- creating one never writes to the
invoice it corrects. No line items and no status lifecycle for MVP
(blueprint Section 16 only asks for "FK invoice_id, for corrections/refund
documentation"); a single amount + reason is enough to document the
correction. `amount` is validated against the invoice's `totalAmount` (the
only upper bound available before Step 10's payment tracking exists).

Financial-mutation audit logging (CLAUDE.md rule 6) applies here for the
first time in this codebase: creating a credit note, and every invoice
status transition (`send`, `void`) and draft edit, writes an
`audit_logs` entry via `AuditService` -- see the `AuditLog` entity's own
doc comment for the append-only design, and
`docs/architecture/scheduled-jobs.md` for the one exception (the
scheduled overdue transition, which has no per-request actor and so
writes its own audit entries directly via the system connection).

## Permissions: routine work stays open, financial corrections don't

`invoicing.invoices.{view,create,send}` are open to every role, the same
"day-to-day sales work" rationale as quotations
(`role-permissions.ts`'s doc comment). `invoicing.invoices.manage` (void
only) and `invoicing.credit_notes.create` are owner/admin-only: voiding an
already-issued invoice number, or issuing a credit against an official
financial record, is a control point in the same category as
`crm.leads.convert` or `organizations.members.manage_roles` -- not routine
data entry. A member can still *view* credit notes.

## What Step 8's abstractions needed to change to be reused here

Asked for explicitly: **`PdfService`, `StorageProvider`, and
`EmailProvider` needed zero changes.** `InvoicesService.send()` follows
`QuotationsService.send()` line for line -- build a doc-definition
(`invoice-pdf.builder.ts`, invoicing's own file, the same way
`quotation-pdf.builder.ts` is quotations'), `pdfService.generate()`,
`storageProvider.upload()`, `emailProvider.send()`. This is the proof the
Step 8 write-up asked for: the seam was drawn in the right place.

**`LineItemTable` (frontend) did need a change**: it was hardcoded to
`QuotationFormValues` via `useFormContext<QuotationFormValues>()`, which
made it unusable by the invoice builder as written. It's now generic over
any form-values type shaped like `{ items: { catalogItemId; quantity }[] }`
-- see `frontend/src/components/LineItemTable.tsx` and
`docs/architecture/line-item-table-decision.md`'s "Reuse in Step 9" note,
now updated to describe what actually changed rather than what was
merely anticipated.

# Document generation & delivery (PDF, file storage, email)

Introduced in Step 8 (Quotations) for the "create a quotation, send it by
email as a PDF" acceptance criteria, and built to be reused as-is by
invoicing (Step 9), which needs the identical PDF/storage/email shape for
invoices and credit notes.

## Why these three pieces are separate

```
QuotationsService.send()
  -> quotation-pdf.builder.ts   (quotation data -> pdfmake doc-definition)
  -> PdfService.generate()      (doc-definition -> PDF bytes)
  -> StorageProvider.upload()   (PDF bytes -> object storage, by key)
  -> EmailProvider.send()       (PDF bytes as an attachment -> customer)
```

Each arrow is a seam a later module reuses independently: invoicing needs
its own doc-definition builder (invoices look different from quotations)
but the exact same `PdfService`, `StorageProvider`, and `EmailProvider`.
Collapsing these into one "send a quotation" function would force
invoicing to either duplicate the PDF/storage/email plumbing or refactor
this module under time pressure -- the build order explicitly calls this
out as the reason to get it right in Step 8.

## PDF generation: `common/pdf/`

`PdfService.generate(docDefinition)` wraps `pdfmake`'s Node printer and
returns PDF bytes. **pdfmake, not Puppeteer/a headless browser**: it needs
no Chromium binary in the Docker image, has no browser-sandbox concerns to
manage in a server process, and its declarative doc-definition format
(`content`/`table`/`columns`) is a good fit for the tabular,
mostly-static-layout documents this product generates (quotations,
invoices, credit notes) -- unlike a browser renderer, there's no HTML/CSS
layer to keep in sync with a design system just for a PDF.

pdfmake ships no official TypeScript types for its Node entry point (only
`@types/pdfmake` for the browser `createPdf` API, whose own
`TDocumentDefinitions` type isn't even publicly re-exported) and its
Node/CJS module has an ESM-interop quirk under this project's `"type":
"module"` setup: a plain `import X from 'pdfmake/js/Printer.js'` under
Node's native ESM loader hands back the whole CJS `exports` object, not
its `.default` (the two collide because the module itself also sets
`exports.default`). `pdf.service.ts` works around both: an ambient
`.d.ts` (`pdfmake-printer.d.ts`) gives the printer a minimal local type,
and the module is loaded via `createRequire(...)` rather than a static
`import`, which sidesteps the interop quirk entirely by never going
through the ESM default-export resolution at all.

`quotation-pdf.builder.ts` is the one place that knows what a *quotation*
PDF looks like; `PdfService` knows nothing about quotations, invoices, or
any other document type. Invoicing gets its own `invoice-pdf.builder.ts`
next to `PdfService`'s single caller, not a fork of the quotation builder.

## File storage: `common/storage/`

Per blueprint Section 33: an interface (`StorageProvider`:
`upload`/`download`/`getSignedDownloadUrl`), a live `S3StorageProvider`
adapter (AWS SDK v3, pointed at any S3-compatible endpoint via
`S3_ENDPOINT` -- AWS S3, Cloudflare R2, DigitalOcean Spaces, or MinIO for
local dev, a deploy-time config choice per the blueprint, never a code
branch), and tenant-prefixed keys
(`org/{organizationId}/quotations/{quotationId}/...`). Reads always go
through a short-lived signed URL (`getSignedDownloadUrl`, 5 minutes for
quotation PDFs) -- there is no public bucket/permanent link for a tenant
document.

A presigned URL is signed against whatever endpoint the S3 client was
constructed with -- in docker-compose, the api container talks to MinIO
over the container network (`S3_ENDPOINT=http://minio:9000`), but a URL
signed against that hostname is unreachable from a browser on the host,
which only knows `http://localhost:9000`. `S3StorageProvider` keeps a
second client, identical except for its endpoint, used only for
`getSignedDownloadUrl` (presigning computes a signature over a canonical
request; it makes no network call, so a second client costs nothing to
construct). `S3_PUBLIC_ENDPOINT` (defaults to `S3_ENDPOINT`) selects it;
`docker-compose.yml` is the one place the two need to differ.

`STORAGE_DRIVER` (env var, default `memory`) selects the adapter:
`MemoryStorageProvider` (an in-process `Map`) is the default specifically
so CI and the unit/e2e suites never need a real S3-compatible endpoint --
`docker-compose.yml`'s dev environment and production both set
`STORAGE_DRIVER=s3`. This is the same shape as the payments module's
planned adapter pattern (blueprint Section 25: `StripeAdapter` |
`ManualAdapter`), just with a test-only adapter standing in for a second
real provider, because there isn't a second real provider to build yet.

## Outbound email: `common/email/`

Wrapped behind `EmailProvider` (`send({to, subject, text, html?,
attachments?})`) even though only one concrete adapter (`SmtpEmailProvider`,
via `nodemailer`) is live, per the blueprint's provider-abstraction
principle applied elsewhere to payments. Plain SMTP means the same adapter
works against a local dev mail-catcher (MailHog, via `docker-compose.yml`)
and a real transactional-email provider in production -- only `SMTP_*`
config differs, never code.

`EMAIL_DRIVER` (env var, default `memory`) mirrors the storage driver
pattern: `MemoryEmailProvider` records every "sent" message in an
in-process array (`sentMessages`) so a test can assert on it directly (see
`quotations.e2e-spec.ts`'s send-flow test, which reads
`app.get(EMAIL_PROVIDER)`), without a real SMTP server in CI.

This is a *direct send* ("email this document to this customer now"), not
the Step 13 `notifications` module (event-driven, in-app + email,
triggered by domain events like "invoice paid"). Step 13 will likely
build on top of `EmailProvider` too, but that's a separate concern
(what to notify whom, and when) layered on top of this one (how an email
actually gets sent).

## What invoicing (Step 9) reuses unchanged

`PdfService`, `StorageProvider`, `EmailProvider`, and the
`STORAGE_DRIVER`/`EMAIL_DRIVER` env-var pattern are all generic already --
Step 9 needs only its own `invoice-pdf.builder.ts` and to call the same
three services from `InvoicingService.send()`, following
`QuotationsService.send()` as the template.

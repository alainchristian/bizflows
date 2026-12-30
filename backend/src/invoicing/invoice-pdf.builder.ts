import { formatDateInTimezone, formatMoney } from '../common/intl/reference-data.js';
import type { PdfDocDefinition } from '../common/pdf/pdf-doc-definition.type.js';
import { InvoiceItem } from './entities/invoice-item.entity.js';
import { Invoice } from './entities/invoice.entity.js';

/**
 * Invoicing's own doc-definition builder, following
 * quotation-pdf.builder.ts's exact shape -- `PdfService` (common/pdf)
 * needed no changes at all to be reused here, per
 * docs/architecture/invoicing.md's "what Step 8 got right" note.
 */
export function buildInvoicePdfDocDefinition(params: {
  organizationName: string;
  organizationTimezone?: string | null;
  customerName: string;
  customerEmail: string | null;
  invoice: Invoice;
  items: InvoiceItem[];
}): PdfDocDefinition {
  const {
    organizationName,
    organizationTimezone,
    customerName,
    customerEmail,
    invoice,
    items,
  } = params;
  const money = (amount: number) => formatMoney(amount, invoice.currencyCode);
  const invoiceNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`;
  const issuedDate = formatDateInTimezone(
    invoice.sentAt ?? invoice.createdAt ?? new Date(),
    organizationTimezone,
  );

  return {
    content: [
      { text: organizationName, style: 'header' },
      { text: `Invoice ${invoiceNumber}`, style: 'subheader' },
      {
        columns: [
          {
            text: [
              { text: 'Customer: ', bold: true },
              customerName,
              customerEmail ? `\n${customerEmail}` : '',
            ],
          },
          {
            text: [
              { text: 'Issued date: ', bold: true },
              issuedDate,
              '\n',
              { text: 'Due date: ', bold: true },
              invoice.dueDate,
            ],
            alignment: 'right',
          },
        ],
        margin: [0, 12, 0, 12],
      },
      {
        table: {
          headerRows: 1,
          widths: ['*', 'auto', 'auto', 'auto'],
          body: [
            [
              { text: 'Item', style: 'tableHeader' },
              { text: 'Qty', style: 'tableHeader' },
              { text: 'Unit price', style: 'tableHeader' },
              { text: 'Line total', style: 'tableHeader' },
            ],
            ...items.map((item) => [
              item.description ? `${item.name}\n${item.description}` : item.name,
              String(item.quantity),
              money(item.unitPriceAmount),
              money(item.lineTotalAmount),
            ]),
          ],
        },
      },
      {
        columns: [
          { text: '', width: '*' },
          {
            width: 'auto',
            table: {
              body: [
                ['Subtotal', money(invoice.subtotalAmount)],
                ['Tax', money(invoice.taxTotalAmount)],
                [
                  { text: 'Total', bold: true },
                  { text: money(invoice.totalAmount), bold: true },
                ],
              ],
            },
            layout: 'noBorders',
          },
        ],
        margin: [0, 12, 0, 0],
      },
      ...(invoice.notes
        ? [{ text: 'Notes', style: 'subheader', margin: [0, 16, 0, 4] as [number, number, number, number] }, invoice.notes]
        : []),
    ],
    styles: {
      header: { fontSize: 18, bold: true },
      subheader: { fontSize: 13, bold: true, margin: [0, 4, 0, 4] },
      tableHeader: { bold: true, fillColor: '#eeeeee' },
    },
    defaultStyle: { fontSize: 10 },
  };
}

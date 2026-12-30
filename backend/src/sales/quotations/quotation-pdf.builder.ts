import { formatDateInTimezone, formatMoney } from '../../common/intl/reference-data.js';
import type { PdfDocDefinition } from '../../common/pdf/pdf-doc-definition.type.js';
import { QuotationItem } from './entities/quotation-item.entity.js';
import { Quotation } from './entities/quotation.entity.js';

/**
 * Builds the pdfmake doc-definition for a quotation -- the only place that
 * knows what a quotation PDF should look like. `PdfService` (common/pdf)
 * knows nothing about quotations; it just turns whatever doc-definition it
 * is handed into bytes, so invoicing (Step 9) gets its own builder here
 * rather than a fork of this one.
 */
export function buildQuotationPdfDocDefinition(params: {
  organizationName: string;
  organizationTimezone?: string | null;
  customerName: string;
  customerEmail: string | null;
  quotation: Quotation;
  items: QuotationItem[];
}): PdfDocDefinition {
  const {
    organizationName,
    organizationTimezone,
    customerName,
    customerEmail,
    quotation,
    items,
  } = params;
  const money = (amount: number) => formatMoney(amount, quotation.currencyCode);
  const issuedDate = formatDateInTimezone(
    quotation.sentAt ?? quotation.createdAt ?? new Date(),
    organizationTimezone,
  );

  return {
    content: [
      { text: organizationName, style: 'header' },
      { text: `Quotation Q-${String(quotation.number).padStart(4, '0')}`, style: 'subheader' },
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
              { text: 'Date: ', bold: true },
              issuedDate,
              '\n',
              { text: 'Valid until: ', bold: true },
              quotation.validUntil ?? '—',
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
                ['Subtotal', money(quotation.subtotalAmount)],
                ['Tax', money(quotation.taxTotalAmount)],
                [
                  { text: 'Total', bold: true },
                  { text: money(quotation.totalAmount), bold: true },
                ],
              ],
            },
            layout: 'noBorders',
          },
        ],
        margin: [0, 12, 0, 0],
      },
      ...(quotation.notes ? [{ text: 'Notes', style: 'subheader', margin: [0, 16, 0, 4] }, quotation.notes] : []),
    ],
    styles: {
      header: { fontSize: 18, bold: true },
      subheader: { fontSize: 13, bold: true, margin: [0, 4, 0, 4] },
      tableHeader: { bold: true, fillColor: '#eeeeee' },
    },
    defaultStyle: { fontSize: 10 },
  };
}

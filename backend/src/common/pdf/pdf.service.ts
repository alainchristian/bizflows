import * as nodeFs from 'node:fs';
import { createRequire } from 'node:module';
import { Injectable } from '@nestjs/common';
import type * as PdfPrinterModuleType from 'pdfmake/js/Printer.js';
import type * as URLResolverModuleType from 'pdfmake/js/URLResolver.js';
import type { PdfDocDefinition } from './pdf-doc-definition.type.js';

const require = createRequire(import.meta.url);

// Both packages are CommonJS. Node's native ESM interop for a plain
// `import X from 'cjs-module'` double-wraps these particular modules (their
// own `exports.default = X` collides with the synthetic namespace's own
// `default`, so `import * as ns` yields `ns.default.default`, not the real
// class) -- loading them via `require` instead sidesteps that interop
// quirk entirely and gets the real class directly.
const PdfPrinter = require('pdfmake/js/Printer.js').default as (typeof PdfPrinterModuleType)['default'];
const URLResolver = require('pdfmake/js/URLResolver.js').default as (typeof URLResolverModuleType)['default'];

// pdfmake's Node printer needs real TTF files on disk (unlike the browser
// build, which embeds a base64 vfs) -- reuse the Roboto family it already
// ships rather than adding another font dependency.
const FONTS = {
  Roboto: {
    normal: require.resolve('pdfmake/fonts/Roboto/Roboto-Regular.ttf'),
    bold: require.resolve('pdfmake/fonts/Roboto/Roboto-Medium.ttf'),
    italics: require.resolve('pdfmake/fonts/Roboto/Roboto-Italic.ttf'),
    bolditalics: require.resolve('pdfmake/fonts/Roboto/Roboto-MediumItalic.ttf'),
  },
};

/**
 * Generic "document definition in, PDF bytes out" wrapper around pdfmake --
 * deliberately knows nothing about quotations/invoices. Per-module code
 * (e.g. `quotation-pdf.builder.ts`) is responsible for building the
 * `TDocumentDefinitions`; this is the one place that touches pdfmake
 * itself, so invoicing (Step 9) reuses it as-is. See
 * docs/architecture/document-generation-and-delivery.md.
 */
// A real `node:fs`-backed adapter satisfying pdfmake's `VirtualFs` shape --
// only used if a doc definition ever references an image/attachment by
// local file path; local (non-http) font paths bypass this entirely.
const virtualFs = {
  existsSync: nodeFs.existsSync,
  readFileSync: (path: string) => nodeFs.readFileSync(path),
  writeFileSync: (path: string, data: unknown) =>
    nodeFs.writeFileSync(path, data as NodeJS.ArrayBufferView),
};

@Injectable()
export class PdfService {
  private readonly printer = new PdfPrinter(FONTS, virtualFs, new URLResolver(virtualFs));

  async generate(docDefinition: PdfDocDefinition): Promise<Buffer> {
    const pdfDoc = await this.printer.createPdfKitDocument(docDefinition);
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      pdfDoc.on('data', (chunk: Buffer) => chunks.push(chunk));
      pdfDoc.on('end', () => resolve(Buffer.concat(chunks)));
      pdfDoc.on('error', reject);
      pdfDoc.end();
    });
  }
}

/**
 * `pdfmake`'s published types (`@types/pdfmake`) only cover the browser
 * entry point (`pdfmake`, a singleton meant to be fed a `vfs`). Server-side
 * generation needs the Node-only `PdfPrinter` class instead (see
 * `pdf.service.ts`), which has no published types -- this ambient
 * declaration is intentionally minimal, just enough for this file's usage.
 */
declare module 'pdfmake/js/Printer.js' {
  import type { PdfDocDefinition } from './pdf-doc-definition.type.js';
  import type PDFKitDocument from 'pdfkit';

  interface FontDescriptor {
    normal: string;
    bold?: string;
    italics?: string;
    bolditalics?: string;
  }

  export interface VirtualFs {
    existsSync(path: string): boolean;
    readFileSync(path: string): Buffer;
    writeFileSync(path: string, data: unknown): void;
  }

  export default class PdfPrinter {
    constructor(
      fonts: Record<string, FontDescriptor>,
      virtualfs?: VirtualFs,
      urlResolver?: unknown,
    );
    createPdfKitDocument(
      docDefinition: PdfDocDefinition,
      options?: object,
    ): Promise<PDFKitDocument>;
  }
}

declare module 'pdfmake/js/URLResolver.js' {
  import type { VirtualFs } from 'pdfmake/js/Printer.js';

  export default class URLResolver {
    constructor(fs?: VirtualFs);
    resolve(url: string, headers?: Record<string, string>): Promise<void>;
  }
}

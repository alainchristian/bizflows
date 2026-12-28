/**
 * pdfmake ships no official types for its Node entry point (only
 * `@types/pdfmake` for the browser `createPdf` API, which doesn't expose
 * its own `TDocumentDefinitions` as a public export -- see
 * `pdfmake-printer.d.ts`). A pdfmake doc-definition is intentionally a
 * loosely-structured nested object (content/table/columns/styles all
 * recurse into each other in ways a precise type wouldn't buy much
 * safety for); this alias exists purely so call sites read as "a pdfmake
 * document", not `any`.
 */
export type PdfDocDefinition = Record<string, unknown>;

/**
 * Provider-agnostic file storage, per blueprint Section 33: tenant-prefixed
 * keys, never a public bucket for tenant documents, always a short-lived
 * signed URL for read access. See
 * docs/architecture/document-generation-and-delivery.md for why this
 * interface exists ahead of a second concrete adapter.
 */
export interface StorageProvider {
  upload(params: { key: string; body: Buffer; contentType: string }): Promise<void>;

  download(key: string): Promise<Buffer>;

  /** A time-limited URL a browser can fetch directly, never a permanent/public link. */
  getSignedDownloadUrl(key: string, expiresInSeconds: number): Promise<string>;
}

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

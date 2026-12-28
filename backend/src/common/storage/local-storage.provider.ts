import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageProvider } from './storage-provider.interface.js';

/**
 * Local-disk adapter behind `StorageProvider`, selected by
 * `STORAGE_DRIVER=local`. Exists so the full quotation/invoice PDF flow
 * works when running natively (no Docker, so no MinIO) -- files land under
 * `STORAGE_LOCAL_DIR`, and read access is still a short-lived *signed* URL
 * (HMAC over key + expiry), never a permanent/public link, matching the
 * guarantees `S3StorageProvider` gives via S3 presigning. The URL is served
 * by `LocalFilesController`. Not intended for production.
 */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  private readonly rootDir: string;
  private readonly signingSecret: string;
  private readonly publicBaseUrl: string;

  constructor(config: ConfigService) {
    this.rootDir = resolve(config.get<string>('STORAGE_LOCAL_DIR') ?? '.local-storage');
    this.signingSecret =
      config.get<string>('STORAGE_LOCAL_SIGNING_SECRET') ??
      config.get<string>('JWT_ACCESS_SECRET') ??
      'local-storage-dev-secret';
    const port = config.get<number>('PORT') ?? 3000;
    this.publicBaseUrl = (
      config.get<string>('API_PUBLIC_URL') ?? `http://localhost:${port}/api/v1`
    ).replace(/\/+$/, '');
  }

  async upload({ key, body }: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const path = this.resolveKey(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  async download(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async getSignedDownloadUrl(key: string, expiresInSeconds: number): Promise<string> {
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const params = new URLSearchParams({
      key,
      expires: String(expires),
      sig: this.sign(key, expires),
    });
    return `${this.publicBaseUrl}/files/local?${params.toString()}`;
  }

  /** Returns true only for an unexpired URL whose signature matches. */
  verify(key: string, expires: number, sig: string): boolean {
    if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = Buffer.from(this.sign(key, expires));
    const actual = Buffer.from(sig);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  private sign(key: string, expires: number): string {
    return createHmac('sha256', this.signingSecret).update(`${key}\n${expires}`).digest('hex');
  }

  /** Maps a storage key to a path, refusing anything that escapes rootDir. */
  private resolveKey(key: string): string {
    const path = resolve(this.rootDir, key);
    if (!path.startsWith(this.rootDir + sep)) {
      throw new Error(`LocalStorageProvider: invalid key "${key}"`);
    }
    return path;
  }
}

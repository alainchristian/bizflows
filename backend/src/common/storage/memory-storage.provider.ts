import { Injectable } from '@nestjs/common';
import { StorageProvider } from './storage-provider.interface.js';

/**
 * In-process stand-in for `StorageProvider`, selected by `STORAGE_DRIVER=memory`
 * (the default, so CI/unit/e2e tests never need a real S3-compatible
 * endpoint). Never used in `docker-compose.yml`'s dev environment or
 * production, where `STORAGE_DRIVER=s3` selects `S3StorageProvider` instead.
 */
@Injectable()
export class MemoryStorageProvider implements StorageProvider {
  private readonly files = new Map<string, Buffer>();

  async upload({ key, body }: { key: string; body: Buffer }): Promise<void> {
    this.files.set(key, body);
  }

  async download(key: string): Promise<Buffer> {
    const file = this.files.get(key);
    if (!file) {
      throw new Error(`MemoryStorageProvider: no file stored for key "${key}"`);
    }
    return file;
  }

  async getSignedDownloadUrl(key: string): Promise<string> {
    return `memory://${key}`;
  }
}

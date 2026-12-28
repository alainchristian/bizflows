import { basename } from 'node:path';
import { Controller, ForbiddenException, Get, Inject, NotFoundException, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { LocalStorageProvider } from './local-storage.provider.js';
import { STORAGE_PROVIDER, type StorageProvider } from './storage-provider.interface.js';

/**
 * Serves files for `LocalStorageProvider`'s signed URLs (the native/no-Docker
 * stand-in for a presigned S3/MinIO URL). Deliberately unauthenticated, like
 * a presigned URL: possession of an unexpired, correctly signed link *is*
 * the authorization. 404s entirely unless `STORAGE_DRIVER=local`.
 */
@Controller('files')
export class LocalFilesController {
  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  @Get('local')
  async download(
    @Query('key') key: string,
    @Query('expires') expires: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ): Promise<void> {
    if (!(this.storage instanceof LocalStorageProvider)) {
      throw new NotFoundException();
    }
    if (!key || !sig || !this.storage.verify(key, Number(expires), sig)) {
      throw new ForbiddenException('Invalid or expired download link');
    }
    let file: Buffer;
    try {
      file = await this.storage.download(key);
    } catch {
      throw new NotFoundException();
    }
    res.setHeader('Content-Type', key.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${basename(key)}"`);
    res.send(file);
  }
}

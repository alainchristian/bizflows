import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LocalFilesController } from './local-files.controller.js';
import { LocalStorageProvider } from './local-storage.provider.js';
import { MemoryStorageProvider } from './memory-storage.provider.js';
import { S3StorageProvider } from './s3-storage.provider.js';
import { STORAGE_PROVIDER } from './storage-provider.interface.js';

@Module({
  imports: [ConfigModule],
  controllers: [LocalFilesController],
  providers: [
    {
      provide: STORAGE_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        switch (config.get<string>('STORAGE_DRIVER')) {
          case 's3':
            return new S3StorageProvider(config);
          case 'local':
            return new LocalStorageProvider(config);
          default:
            return new MemoryStorageProvider();
        }
      },
    },
  ],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}

import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EMAIL_PROVIDER } from './email-provider.interface.js';
import { FileEmailProvider } from './file-email.provider.js';
import { MemoryEmailProvider } from './memory-email.provider.js';
import { SmtpEmailProvider } from './smtp-email.provider.js';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: EMAIL_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        switch (config.get<string>('EMAIL_DRIVER')) {
          case 'smtp':
            return new SmtpEmailProvider(config);
          case 'file':
            return new FileEmailProvider(config);
          default:
            return new MemoryEmailProvider();
        }
      },
    },
  ],
  exports: [EMAIL_PROVIDER],
})
export class EmailModule {}

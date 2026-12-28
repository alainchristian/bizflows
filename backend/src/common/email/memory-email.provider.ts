import { Injectable, Logger } from '@nestjs/common';
import { EmailProvider, SendEmailParams } from './email-provider.interface.js';

/**
 * In-process stand-in for `EmailProvider`, selected by `EMAIL_DRIVER=memory`
 * (the default, so CI/unit/e2e tests never need a real SMTP server). Keeps
 * every "sent" message in memory so a test can assert on it (e.g. the E2E
 * quotation send flow) by injecting `EMAIL_PROVIDER` and reading
 * `sentMessages`. Never used in `docker-compose.yml`'s dev environment or
 * production, where `EMAIL_DRIVER=smtp` selects `SmtpEmailProvider` instead.
 */
@Injectable()
export class MemoryEmailProvider implements EmailProvider {
  private readonly logger = new Logger(MemoryEmailProvider.name);
  readonly sentMessages: SendEmailParams[] = [];

  async send(params: SendEmailParams): Promise<void> {
    this.sentMessages.push(params);
    this.logger.log(`Email "sent" (memory driver) to ${params.to}: ${params.subject}`);
  }
}

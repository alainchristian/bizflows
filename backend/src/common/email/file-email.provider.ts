import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { EmailProvider, SendEmailParams } from './email-provider.interface.js';

/**
 * Native/no-Docker stand-in for a mail-catcher (MailHog), selected by
 * `EMAIL_DRIVER=file`. Builds the exact same MIME message the SMTP adapter
 * would send (via nodemailer's stream transport) and writes it to
 * `EMAIL_FILE_DIR` as a `.eml` file -- open it in Outlook/Thunderbird to
 * see the body and PDF attachment. Not intended for production.
 */
@Injectable()
export class FileEmailProvider implements EmailProvider {
  private readonly logger = new Logger(FileEmailProvider.name);
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  private readonly outputDir: string;

  constructor(config: ConfigService) {
    this.fromAddress = config.get<string>('SMTP_FROM_ADDRESS') ?? 'no-reply@bizflow.example';
    this.outputDir = resolve(config.get<string>('EMAIL_FILE_DIR') ?? '.local-mail');
    this.transporter = createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  }

  async send(params: SendEmailParams): Promise<void> {
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
      attachments: params.attachments?.map((attachment) => ({
        filename: attachment.filename,
        content: attachment.content,
        contentType: attachment.contentType,
      })),
    });
    await mkdir(this.outputDir, { recursive: true });
    const safeTo = params.to.replace(/[^a-zA-Z0-9@._-]/g, '_');
    const file = join(this.outputDir, `${new Date().toISOString().replace(/[:.]/g, '-')}_${safeTo}.eml`);
    await writeFile(file, info.message as Buffer);
    this.logger.log(`Email written to ${file} (to ${params.to}: ${params.subject})`);
  }
}

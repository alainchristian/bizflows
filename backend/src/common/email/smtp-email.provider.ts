import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { EmailProvider, SendEmailParams } from './email-provider.interface.js';

/**
 * Sanitized error thrown when SMTP delivery fails. Carries only a safe
 * error code/class (never the raw SMTP message, which often includes
 * recipient e-mail addresses like `550 5.1.1 <user@example.com> user unknown`).
 */
export class EmailDeliveryError extends Error {
  readonly code: string;
  readonly responseCode?: number;

  constructor(code: string, responseCode?: number) {
    super(`Email delivery failed (${code})`);
    this.name = 'EmailDeliveryError';
    this.code = code;
    this.responseCode = responseCode;
  }
}

export function extractSafeMailErrorCode(err: unknown): {
  code: string;
  responseCode?: number;
} {
  let baseCode = 'UNKNOWN';
  let responseCode: number | undefined;

  if (err && typeof err === 'object') {
    const rawCode = (err as { code?: unknown }).code;
    if (typeof rawCode === 'string' && /^[A-Z0-9_:-]+$/i.test(rawCode)) {
      baseCode = rawCode;
    } else if (err instanceof Error && err.name && /^[A-Za-z0-9_]+$/.test(err.name)) {
      baseCode = err.name;
    }

    const rawResponseCode = (err as { responseCode?: unknown }).responseCode;
    if (typeof rawResponseCode === 'number' && Number.isInteger(rawResponseCode)) {
      responseCode = rawResponseCode;
    }
  }

  const code =
    responseCode !== undefined && !baseCode.includes(`:${responseCode}`)
      ? `${baseCode}:${responseCode}`
      : baseCode;

  return { code, responseCode };
}

/**
 * The one live adapter behind `EmailProvider`. Plain SMTP so it works
 * against any provider (a real transactional-email service in production,
 * or a local dev mail-catcher like MailHog/Maildev via docker-compose)
 * without a code change -- only `SMTP_*` env vars differ.
 */
@Injectable()
export class SmtpEmailProvider implements EmailProvider {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;

  constructor(config: ConfigService) {
    this.fromAddress = config.get<string>('SMTP_FROM_ADDRESS') ?? 'no-reply@bizflow.example';
    const timeoutMs = config.get<number>('SMTP_TIMEOUT_MS') ?? 10_000;
    this.transporter = createTransport({
      host: config.get<string>('SMTP_HOST'),
      port: config.get<number>('SMTP_PORT'),
      secure: config.get<boolean>('SMTP_SECURE'),
      connectionTimeout: timeoutMs,
      greetingTimeout: timeoutMs,
      socketTimeout: timeoutMs,
      auth: config.get<string>('SMTP_USER')
        ? {
            user: config.get<string>('SMTP_USER'),
            pass: config.get<string>('SMTP_PASSWORD'),
          }
        : undefined,
    });
  }

  async send(params: SendEmailParams): Promise<void> {
    try {
      await this.transporter.sendMail({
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
    } catch (err) {
      const { code, responseCode } = extractSafeMailErrorCode(err);
      throw new EmailDeliveryError(code, responseCode);
    }
  }
}

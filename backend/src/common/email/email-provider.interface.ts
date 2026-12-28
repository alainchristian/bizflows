/**
 * Provider-agnostic outbound email, wrapped behind an interface even though
 * only one adapter is live -- per the same provider-abstraction principle
 * the blueprint applies to payments (Section 25). See
 * docs/architecture/document-generation-and-delivery.md.
 */
export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface SendEmailParams {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
}

export interface EmailProvider {
  send(params: SendEmailParams): Promise<void>;
}

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

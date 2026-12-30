import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service.js';
import { formatDateInTimezone } from '../common/intl/reference-data.js';
import { getOrganizationStatus } from '../common/organization-status.js';
import { STORAGE_PROVIDER } from '../common/storage/storage-provider.interface.js';
import type { StorageProvider } from '../common/storage/storage-provider.interface.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { CustomersService } from '../crm/customers.service.js';
import { InvoiceStatus } from '../invoicing/invoice-status.enum.js';
import { InvoicesService } from '../invoicing/invoices.service.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { QuotationStatus } from '../sales/quotations/quotation-status.enum.js';
import { QuotationsService } from '../sales/quotations/quotations.service.js';
import { DocumentShareType } from './document-share-type.enum.js';
import { DocumentShareLink } from './entities/document-share-link.entity.js';
import {
  DocumentShareLinksRepository,
  type ResolvedShareLookup,
} from './repositories/document-share-links.repository.js';

const TOKEN_BYTES = 32; // 256 random bits (>= 128 bits required)
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const NOT_FOUND_MESSAGE = 'Document not found';

export interface ShareLinkResponse {
  active: boolean;
  url: string | null;
  createdAt: string | null;
}

export interface PublicActiveInvoiceResponse {
  documentType: 'invoice';
  businessName: string;
  customerName: string;
  documentNumber: string;
  issueDate: string;
  dueDate: string;
  status: Exclude<InvoiceStatus, InvoiceStatus.DRAFT | InvoiceStatus.VOID>;
  totalAmount: number;
  paidAmount: number;
  creditedAmount: number;
  balanceDue: number;
  currency: string;
}

export interface PublicVoidInvoiceResponse {
  documentType: 'invoice';
  businessName: string;
  customerName: string;
  documentNumber: string;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus.VOID;
  totalAmount: number;
  currency: string;
}

export interface PublicQuotationResponse {
  documentType: 'quotation';
  businessName: string;
  customerName: string;
  documentNumber: string;
  issueDate: string;
  validUntil: string | null;
  status: Exclude<QuotationStatus, QuotationStatus.DRAFT>;
  totalAmount: number;
  currency: string;
}

export type PublicDocumentResponse =
  | PublicActiveInvoiceResponse
  | PublicVoidInvoiceResponse
  | PublicQuotationResponse;

export interface PublicDocumentPdfResult {
  buffer: Buffer;
  filename: string;
}

@Injectable()
export class DocumentShareLinksService {
  constructor(
    private readonly shareLinksRepository: DocumentShareLinksRepository,
    private readonly tenantContext: TenantContextStore,
    private readonly invoicesService: InvoicesService,
    private readonly quotationsService: QuotationsService,
    private readonly customersService: CustomersService,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    @Inject(STORAGE_PROVIDER) private readonly storageProvider: StorageProvider,
  ) {}

  async getInvoiceShareLink(invoiceId: string): Promise<ShareLinkResponse> {
    await this.invoicesService.findById(invoiceId);
    const active = await this.shareLinksRepository.findActiveForDocument(
      DocumentShareType.INVOICE,
      invoiceId,
    );
    return this.toShareLinkResponse(active);
  }

  async createInvoiceShareLink(
    invoiceId: string,
    actorUserId: string,
  ): Promise<ShareLinkResponse> {
    const invoice = await this.invoicesService.lockForUpdate(invoiceId);
    if (invoice.status === InvoiceStatus.DRAFT || invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException(
        'A share link can only be created for an issued, non-void invoice',
      );
    }

    const existing = await this.shareLinksRepository.findActiveForDocument(
      DocumentShareType.INVOICE,
      invoiceId,
    );
    if (existing && existing.token) {
      return this.toShareLinkResponse(existing);
    }

    const { token, tokenHash } = this.generateToken();
    const created = await this.shareLinksRepository.createWithLookup({
      documentType: DocumentShareType.INVOICE,
      documentId: invoiceId,
      tokenHash,
      token,
      createdByUserId: actorUserId,
    });

    await this.auditService.record({
      actorUserId,
      action: 'invoice.share_link_created',
      entityType: 'invoice',
      entityId: invoiceId,
      newValue: { shareLinkId: created.id },
    });

    return this.toShareLinkResponse(created);
  }

  async revokeInvoiceShareLink(
    invoiceId: string,
    actorUserId: string,
  ): Promise<ShareLinkResponse> {
    await this.invoicesService.lockForUpdate(invoiceId);
    const existing = await this.shareLinksRepository.findActiveForDocument(
      DocumentShareType.INVOICE,
      invoiceId,
    );
    if (!existing) {
      return { active: false, url: null, createdAt: null };
    }

    const revoked = await this.shareLinksRepository.revokeLink(existing);
    await this.auditService.record({
      actorUserId,
      action: 'invoice.share_link_revoked',
      entityType: 'invoice',
      entityId: invoiceId,
      oldValue: { shareLinkId: existing.id },
      newValue: { revokedAt: revoked.revokedAt?.toISOString() ?? null },
    });

    return { active: false, url: null, createdAt: null };
  }

  async getQuotationShareLink(quotationId: string): Promise<ShareLinkResponse> {
    await this.quotationsService.findById(quotationId);
    const active = await this.shareLinksRepository.findActiveForDocument(
      DocumentShareType.QUOTATION,
      quotationId,
    );
    return this.toShareLinkResponse(active);
  }

  async createQuotationShareLink(
    quotationId: string,
    actorUserId: string,
  ): Promise<ShareLinkResponse> {
    const quotation = await this.quotationsService.lockForUpdate(quotationId);
    if (quotation.status === QuotationStatus.DRAFT) {
      throw new BadRequestException(
        'A share link can only be created for an issued quotation',
      );
    }

    const existing = await this.shareLinksRepository.findActiveForDocument(
      DocumentShareType.QUOTATION,
      quotationId,
    );
    if (existing && existing.token) {
      return this.toShareLinkResponse(existing);
    }

    const { token, tokenHash } = this.generateToken();
    const created = await this.shareLinksRepository.createWithLookup({
      documentType: DocumentShareType.QUOTATION,
      documentId: quotationId,
      tokenHash,
      token,
      createdByUserId: actorUserId,
    });

    await this.auditService.record({
      actorUserId,
      action: 'quotation.share_link_created',
      entityType: 'quotation',
      entityId: quotationId,
      newValue: { shareLinkId: created.id },
    });

    return this.toShareLinkResponse(created);
  }

  async revokeQuotationShareLink(
    quotationId: string,
    actorUserId: string,
  ): Promise<ShareLinkResponse> {
    await this.quotationsService.lockForUpdate(quotationId);
    const existing = await this.shareLinksRepository.findActiveForDocument(
      DocumentShareType.QUOTATION,
      quotationId,
    );
    if (!existing) {
      return { active: false, url: null, createdAt: null };
    }

    const revoked = await this.shareLinksRepository.revokeLink(existing);
    await this.auditService.record({
      actorUserId,
      action: 'quotation.share_link_revoked',
      entityType: 'quotation',
      entityId: quotationId,
      oldValue: { shareLinkId: existing.id },
      newValue: { revokedAt: revoked.revokedAt?.toISOString() ?? null },
    });

    return { active: false, url: null, createdAt: null };
  }

  async getPublicDocument(token: string): Promise<PublicDocumentResponse> {
    const resolved = await this.resolvePublicShare(token);
    const org = await this.organizationsService.getPublicInfo();

    if (resolved.documentType === DocumentShareType.INVOICE) {
      let invoice;
      try {
        invoice = await this.invoicesService.findDetailById(resolved.documentId);
      } catch {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      if (invoice.status === InvoiceStatus.DRAFT || !invoice.sentAt) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }

      const customer = await this.customersService.findById(invoice.customerId);
      const documentNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`;
      const issueDate = formatDateInTimezone(invoice.sentAt, org.timezone);

      if (invoice.status === InvoiceStatus.VOID) {
        return {
          documentType: 'invoice',
          businessName: org.name,
          customerName: customer.name,
          documentNumber,
          issueDate,
          dueDate: invoice.dueDate,
          status: InvoiceStatus.VOID,
          totalAmount: invoice.totalAmount,
          currency: invoice.currencyCode,
        };
      }

      return {
        documentType: 'invoice',
        businessName: org.name,
        customerName: customer.name,
        documentNumber,
        issueDate,
        dueDate: invoice.dueDate,
        status: invoice.status,
        totalAmount: invoice.totalAmount,
        paidAmount: invoice.paidAmount,
        creditedAmount: invoice.creditedAmount,
        balanceDue: invoice.balanceDue,
        currency: invoice.currencyCode,
      };
    }

    let quotation;
    try {
      quotation = await this.quotationsService.findById(resolved.documentId);
    } catch {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    if (quotation.status === QuotationStatus.DRAFT || !quotation.sentAt) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }

    const customer = await this.customersService.findById(quotation.customerId);
    const documentNumber = `Q-${String(quotation.number).padStart(4, '0')}`;
    const issueDate = formatDateInTimezone(quotation.sentAt, org.timezone);

    return {
      documentType: 'quotation',
      businessName: org.name,
      customerName: customer.name,
      documentNumber,
      issueDate,
      validUntil: quotation.validUntil,
      status: quotation.status,
      totalAmount: quotation.totalAmount,
      currency: quotation.currencyCode,
    };
  }

  async getPublicDocumentPdf(token: string): Promise<PublicDocumentPdfResult> {
    const resolved = await this.resolvePublicShare(token);

    let pdfStorageKey: string | null = null;
    let safeName = 'document';

    if (resolved.documentType === DocumentShareType.INVOICE) {
      let invoice;
      try {
        invoice = await this.invoicesService.findById(resolved.documentId);
      } catch {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      if (
        invoice.status === InvoiceStatus.DRAFT ||
        invoice.status === InvoiceStatus.VOID ||
        !invoice.pdfStorageKey
      ) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      pdfStorageKey = invoice.pdfStorageKey;
      safeName = `invoice-${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`;
    } else {
      let quotation;
      try {
        quotation = await this.quotationsService.findById(resolved.documentId);
      } catch {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      if (quotation.status === QuotationStatus.DRAFT || !quotation.pdfStorageKey) {
        throw new NotFoundException(NOT_FOUND_MESSAGE);
      }
      pdfStorageKey = quotation.pdfStorageKey;
      safeName = `quotation-Q-${String(quotation.number).padStart(4, '0')}`;
    }

    let buffer: Buffer;
    try {
      buffer = await this.storageProvider.download(pdfStorageKey);
    } catch {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }

    const sanitized = safeName.replace(/[^A-Za-z0-9._-]/g, '-');
    return {
      buffer,
      filename: `${sanitized}.pdf`,
    };
  }

  private async resolvePublicShare(token: string): Promise<ResolvedShareLookup> {
    if (!TOKEN_PATTERN.test(token)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }

    const tokenHash = this.hashToken(token);
    const resolved = await this.shareLinksRepository.resolveLookupByHash(tokenHash);
    if (!resolved) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }

    await this.tenantContext.setOrganizationId(resolved.organizationId);

    const orgStatus = await getOrganizationStatus(
      this.tenantContext.manager,
      resolved.organizationId,
    );
    if (orgStatus === 'suspended') {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }

    return resolved;
  }

  private generateToken(): { token: string; tokenHash: string } {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    return { token, tokenHash: this.hashToken(token) };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  private toShareLinkResponse(link: DocumentShareLink | null): ShareLinkResponse {
    if (!link || !link.token || link.revokedAt) {
      return { active: false, url: null, createdAt: null };
    }
    return {
      active: true,
      url: `${this.getAppBaseUrl()}/d/${link.token}`,
      createdAt: link.createdAt.toISOString(),
    };
  }

  private getAppBaseUrl(): string {
    const raw = this.configService.get<string>('APP_BASE_URL') ?? 'http://localhost:5173';
    return raw.replace(/\/+$/, '');
  }
}

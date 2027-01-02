import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { CustomersService } from '../../crm/customers.service.js';
import { DocumentEmailLimiterService } from '../../common/email/document-email-limiter.service.js';
import { EMAIL_PROVIDER } from '../../common/email/email-provider.interface.js';
import type { EmailProvider } from '../../common/email/email-provider.interface.js';
import { MembershipsService } from '../../common/memberships/memberships.service.js';
import { Permission } from '../../common/permissions/permission.enum.js';
import { roleHasPermission } from '../../common/permissions/role-permissions.js';
import { OrganizationsService } from '../../organizations/organizations.service.js';
import { PdfService } from '../../common/pdf/pdf.service.js';
import { STORAGE_PROVIDER } from '../../common/storage/storage-provider.interface.js';
import type { StorageProvider } from '../../common/storage/storage-provider.interface.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { CatalogItemsService } from '../catalog-items.service.js';
import { TaxCalculationService } from '../tax-calculation.service.js';
import type { TaxLineInput, TaxRuleInput } from '../tax-calculation.types.js';
import { TaxRulesService } from '../tax-rules.service.js';
import { CreateQuotationItemDto } from './dto/create-quotation-item.dto.js';
import { CreateQuotationDto } from './dto/create-quotation.dto.js';
import { UpdateQuotationDto } from './dto/update-quotation.dto.js';
import { QuotationItem } from './entities/quotation-item.entity.js';
import { Quotation } from './entities/quotation.entity.js';
import { buildQuotationPdfDocDefinition } from './quotation-pdf.builder.js';
import { QuotationResponseSource } from './quotation-response-source.enum.js';
import { QuotationStatus } from './quotation-status.enum.js';
import { assertValidQuotationTransition } from './quotation-status.state-machine.js';
import { QuotationItemsRepository } from './repositories/quotation-items.repository.js';
import { QuotationsRepository } from './repositories/quotations.repository.js';

export interface QuotationDetail extends Quotation {
  items: QuotationItem[];
}

export interface UnseenCustomerAnswerItem {
  quotationId: string;
  quotationNumber: string;
  customerName: string;
  outcome: 'accepted' | 'declined';
  responderName: string | null;
  reason: string | null;
  respondedAt: string;
  totalAmount: number;
  currencyCode: string;
}

export interface UnseenCustomerAnswersResponse {
  totalCount: number;
  canMarkSeen: boolean;
  items: UnseenCustomerAnswerItem[];
}

export interface MarkResponseSeenResponse {
  quotationId: string;
  seenAt: string;
  seenByUserId: string | null;
}

const PDF_SIGNED_URL_TTL_SECONDS = 5 * 60;
const UNSEEN_ANSWERS_LIMIT = 20;

@Injectable()
export class QuotationsService {
  constructor(
    private readonly quotationsRepository: QuotationsRepository,
    private readonly quotationItemsRepository: QuotationItemsRepository,
    private readonly catalogItemsService: CatalogItemsService,
    private readonly taxRulesService: TaxRulesService,
    private readonly taxCalculationService: TaxCalculationService,
    private readonly customersService: CustomersService,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
    private readonly pdfService: PdfService,
    @Inject(STORAGE_PROVIDER) private readonly storageProvider: StorageProvider,
    @Inject(EMAIL_PROVIDER) private readonly emailProvider: EmailProvider,
    @Optional() private readonly membershipsService?: MembershipsService,
    @Optional() private readonly tenantContext?: TenantContextStore,
    @Optional() private readonly emailLimiter?: DocumentEmailLimiterService,
  ) {}

  list(): Promise<Quotation[]> {
    return this.quotationsRepository.listForCurrentOrganization();
  }

  async listUnseenCustomerAnswers(actorUserId: string): Promise<UnseenCustomerAnswersResponse> {
    let canMarkSeen = false;
    const organizationId = this.tenantContext?.organizationId;
    if (this.membershipsService && organizationId) {
      const membership = await this.membershipsService.findMembership(actorUserId, organizationId);
      if (membership) {
        canMarkSeen = roleHasPermission(membership.role, Permission.SALES_QUOTATIONS_MANAGE);
      }
    }

    const { totalCount, rows } =
      await this.quotationsRepository.listUnseenCustomerAnswers(UNSEEN_ANSWERS_LIMIT);

    return {
      totalCount,
      canMarkSeen,
      items: rows.map((row) => ({
        quotationId: row.id,
        quotationNumber: `Q-${String(row.number).padStart(4, '0')}`,
        customerName: row.customerName,
        outcome: row.status === 'accepted' ? 'accepted' : 'declined',
        responderName: row.responderName,
        reason: row.responseReason,
        respondedAt: row.respondedAt.toISOString(),
        totalAmount: row.totalAmount,
        currencyCode: row.currencyCode,
      })),
    };
  }

  async markResponseSeen(id: string, actorUserId: string): Promise<MarkResponseSeenResponse> {
    const quotation = await this.findByIdForUpdate(id);
    const isAnswered =
      quotation.status === QuotationStatus.ACCEPTED ||
      quotation.status === QuotationStatus.REJECTED;
    if (!isAnswered || quotation.responseSource !== QuotationResponseSource.SHARE_LINK) {
      throw new ConflictException(
        'Only customer share-link answers can be marked as seen',
      );
    }

    if (quotation.responseSeenAt) {
      return {
        quotationId: quotation.id,
        seenAt: quotation.responseSeenAt.toISOString(),
        seenByUserId: quotation.responseSeenByUserId,
      };
    }

    const stamped = await this.quotationsRepository.markResponseSeenAtomically(
      quotation.id,
      actorUserId,
    );
    if (!stamped) {
      const reloaded = await this.findById(id);
      return {
        quotationId: reloaded.id,
        seenAt: (reloaded.responseSeenAt ?? new Date()).toISOString(),
        seenByUserId: reloaded.responseSeenByUserId,
      };
    }

    return {
      quotationId: quotation.id,
      seenAt: stamped.seenAt.toISOString(),
      seenByUserId: stamped.seenByUserId,
    };
  }

  async markAllResponsesSeen(
    upToQuotationId: string,
    actorUserId: string,
  ): Promise<{ markedCount: number }> {
    const reference = await this.findById(upToQuotationId);
    const isAnswered =
      reference.status === QuotationStatus.ACCEPTED ||
      reference.status === QuotationStatus.REJECTED;
    if (
      !isAnswered ||
      reference.responseSource !== QuotationResponseSource.SHARE_LINK ||
      !reference.respondedAt
    ) {
      throw new ConflictException(
        'The reference quotation does not have a customer share-link answer',
      );
    }

    const markedCount = await this.quotationsRepository.markAllResponsesSeenUpTo(
      reference.id,
      actorUserId,
    );
    return { markedCount };
  }

  async findById(id: string): Promise<Quotation> {
    const quotation = await this.quotationsRepository.findByIdInCurrentOrganization(id);
    if (!quotation) {
      throw new NotFoundException('Quotation not found');
    }
    return quotation;
  }

  lockForUpdate(id: string): Promise<Quotation> {
    return this.findByIdForUpdate(id);
  }

  async findDetailById(id: string): Promise<QuotationDetail> {
    const quotation = await this.findById(id);
    const items = await this.quotationItemsRepository.listForQuotation(id);
    return { ...quotation, items };
  }

  async create(dto: CreateQuotationDto): Promise<QuotationDetail> {
    await this.customersService.findById(dto.customerId); // 404s on a missing/foreign customer

    const { lineInputs, snapshots } = await this.resolveLineItems(dto.items, dto.currencyCode);
    const calculation = this.taxCalculationService.calculate(lineInputs);

    const number = await this.organizationsService.reserveNextQuotationNumber();
    const quotation = await this.quotationsRepository.create({
      number,
      customerId: dto.customerId,
      status: QuotationStatus.DRAFT,
      currencyCode: dto.currencyCode,
      subtotalAmount: calculation.subtotal,
      taxTotalAmount: calculation.taxTotal,
      totalAmount: calculation.total,
      validUntil: dto.validUntil ?? null,
      notes: dto.notes ?? null,
      pdfStorageKey: null,
      sentAt: null,
      emailedAt: null,
      respondedAt: null,
    });

    const items = await this.saveItems(quotation.id, snapshots, calculation.lines);
    return { ...quotation, items };
  }

  async update(id: string, dto: UpdateQuotationDto): Promise<QuotationDetail> {
    const quotation = await this.findByIdForUpdate(id);
    if (quotation.status !== QuotationStatus.DRAFT) {
      throw new BadRequestException('Only a draft quotation can be edited');
    }

    const currencyCode = dto.currencyCode ?? quotation.currencyCode;
    if (dto.currencyCode && dto.currencyCode !== quotation.currencyCode && !dto.items) {
      throw new BadRequestException(
        'Changing currencyCode requires resubmitting items so they can be re-validated against it',
      );
    }
    if (dto.customerId) {
      await this.customersService.findById(dto.customerId);
    }

    let updated = await this.quotationsRepository.mergeAndSave(quotation, {
      customerId: dto.customerId,
      currencyCode,
      validUntil: dto.validUntil !== undefined ? dto.validUntil : quotation.validUntil,
      notes: dto.notes !== undefined ? dto.notes : quotation.notes,
    });

    let items = await this.quotationItemsRepository.listForQuotation(id);

    if (dto.items) {
      const { lineInputs, snapshots } = await this.resolveLineItems(dto.items, currencyCode);
      const calculation = this.taxCalculationService.calculate(lineInputs);

      await this.quotationItemsRepository.deleteAllForQuotation(id);
      items = await this.saveItems(id, snapshots, calculation.lines);

      updated = await this.quotationsRepository.mergeAndSave(updated, {
        subtotalAmount: calculation.subtotal,
        taxTotalAmount: calculation.taxTotal,
        totalAmount: calculation.total,
      });
    }

    return { ...updated, items };
  }

  /** Generates the PDF, uploads it, and transitions draft -> sent without emailing. */
  async issue(id: string, actorUserId: string): Promise<QuotationDetail> {
    const quotation = await this.findByIdForUpdate(id);
    assertValidQuotationTransition(quotation.status, QuotationStatus.SENT);
    const previousStatus = quotation.status;

    const items = await this.quotationItemsRepository.listForQuotation(id);
    const customer = await this.customersService.findById(quotation.customerId);
    const organization = await this.organizationsService.getCurrentOrganization();
    const issuedAt = new Date();

    const pdfBuffer = await this.pdfService.generate(
      buildQuotationPdfDocDefinition({
        organizationName: organization.name,
        organizationTimezone: organization.timezone,
        customerName: customer.name,
        customerEmail: customer.email,
        quotation: { ...quotation, sentAt: issuedAt },
        items,
      }),
    );

    const pdfStorageKey = `org/${quotation.organizationId}/quotations/${quotation.id}/quotation-${quotation.number}.pdf`;
    await this.storageProvider.upload({
      key: pdfStorageKey,
      body: pdfBuffer,
      contentType: 'application/pdf',
    });

    const updated = await this.quotationsRepository.mergeAndSave(quotation, {
      status: QuotationStatus.SENT,
      pdfStorageKey,
      sentAt: issuedAt,
    });

    await this.auditService.record({
      actorUserId,
      action: 'quotation.issued',
      entityType: 'quotation',
      entityId: id,
      oldValue: { status: previousStatus },
      newValue: { status: QuotationStatus.SENT, sentAt: issuedAt.toISOString() },
    });

    return { ...updated, items };
  }

  /**
   * On a draft: generates the PDF, uploads it, emails it to the customer, and
   * transitions draft -> sent. On an already-issued (`sent`) quotation:
   * downloads the stored PDF (never generates a new one), emails it, and
   * updates `emailedAt`.
   */
  async send(id: string, actorUserId: string): Promise<QuotationDetail> {
    if (this.emailLimiter) {
      return this.emailLimiter.runWithSlot(() => this.sendWithinSlot(id, actorUserId));
    }
    return this.sendWithinSlot(id, actorUserId);
  }

  private async sendWithinSlot(id: string, actorUserId: string): Promise<QuotationDetail> {
    const snapshot = await this.findById(id);
    const initialEmailedAtMs = snapshot.emailedAt ? snapshot.emailedAt.getTime() : null;

    const quotation = await this.findByIdForUpdate(id);
    if (
      quotation.status !== QuotationStatus.DRAFT &&
      quotation.status !== QuotationStatus.SENT
    ) {
      assertValidQuotationTransition(quotation.status, QuotationStatus.SENT);
    }
    const lockedEmailedAtMs = quotation.emailedAt ? quotation.emailedAt.getTime() : null;
    if (
      lockedEmailedAtMs !== initialEmailedAtMs ||
      this.quotationsRepository.wasEmailedSinceRequestStart(id)
    ) {
      throw new ConflictException('This quotation was already emailed by a concurrent request');
    }

    const items = await this.quotationItemsRepository.listForQuotation(id);
    const customer = await this.customersService.findById(quotation.customerId);
    if (!customer.email) {
      throw new BadRequestException('Customer has no email address on file');
    }
    const organization = await this.organizationsService.getCurrentOrganization();
    const quoteNumber = `Q-${String(quotation.number).padStart(4, '0')}`;

    if (quotation.status === QuotationStatus.DRAFT) {
      const previousStatus = quotation.status;
      const issuedAt = new Date();

      const pdfBuffer = await this.pdfService.generate(
        buildQuotationPdfDocDefinition({
          organizationName: organization.name,
          organizationTimezone: organization.timezone,
          customerName: customer.name,
          customerEmail: customer.email,
          quotation: { ...quotation, sentAt: issuedAt },
          items,
        }),
      );

      const pdfStorageKey = `org/${quotation.organizationId}/quotations/${quotation.id}/quotation-${quotation.number}.pdf`;
      await this.storageProvider.upload({
        key: pdfStorageKey,
        body: pdfBuffer,
        contentType: 'application/pdf',
      });

      await this.emailProvider.send({
        to: customer.email,
        subject: `${organization.name}: Quotation ${quoteNumber}`,
        text: `Hi ${customer.name},\n\nPlease find attached quotation ${quoteNumber} for your review.\n\nThanks,\n${organization.name}`,
        attachments: [
          {
            filename: `quotation-${quotation.number}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
      });

      const updated = await this.quotationsRepository.mergeAndSave(quotation, {
        status: QuotationStatus.SENT,
        pdfStorageKey,
        sentAt: issuedAt,
      });
      const emailedAt = await this.quotationsRepository.stampEmailedAtNow(id);
      updated.emailedAt = emailedAt;
      this.quotationsRepository.recordEmailed(id);

      await this.auditService.record({
        actorUserId,
        action: 'quotation.issued',
        entityType: 'quotation',
        entityId: id,
        oldValue: { status: previousStatus },
        newValue: { status: QuotationStatus.SENT, sentAt: issuedAt.toISOString() },
      });
      await this.auditService.record({
        actorUserId,
        action: 'quotation.emailed',
        entityType: 'quotation',
        entityId: id,
        oldValue: { emailedAt: null },
        newValue: { emailedAt: emailedAt.toISOString(), to: customer.email },
      });

      return { ...updated, items };
    }

    if (!quotation.pdfStorageKey) {
      throw new BadRequestException('This quotation has no stored PDF to email');
    }

    const previousEmailedAt = quotation.emailedAt;
    const pdfBuffer = await this.storageProvider.download(quotation.pdfStorageKey);

    await this.emailProvider.send({
      to: customer.email,
      subject: `${organization.name}: Quotation ${quoteNumber}`,
      text: `Hi ${customer.name},\n\nPlease find attached quotation ${quoteNumber} for your review.\n\nThanks,\n${organization.name}`,
      attachments: [
        {
          filename: `quotation-${quotation.number}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    const emailedAt = await this.quotationsRepository.stampEmailedAtNow(id);
    quotation.emailedAt = emailedAt;
    this.quotationsRepository.recordEmailed(id);

    await this.auditService.record({
      actorUserId,
      action: 'quotation.emailed',
      entityType: 'quotation',
      entityId: id,
      oldValue: { emailedAt: previousEmailedAt ? previousEmailedAt.toISOString() : null },
      newValue: { emailedAt: emailedAt.toISOString(), to: customer.email },
    });

    return { ...quotation, items };
  }

  async accept(id: string, actorUserId: string | null = null): Promise<Quotation> {
    return this.transition(id, QuotationStatus.ACCEPTED, actorUserId);
  }

  async reject(id: string, actorUserId: string | null = null): Promise<Quotation> {
    return this.transition(id, QuotationStatus.REJECTED, actorUserId);
  }

  async expire(id: string): Promise<Quotation> {
    return this.transition(id, QuotationStatus.EXPIRED, null);
  }

  /**
   * Records a customer's response submitted via an active public share link.
   * Caller MUST already hold a `FOR UPDATE` lock on `quotation` and have
   * verified link activity, status, `validUntil`, and business status.
   */
  async recordShareLinkResponse(
    quotation: Quotation,
    input: {
      toStatus: QuotationStatus.ACCEPTED | QuotationStatus.REJECTED;
      respondedAt: Date;
      responderName: string;
      responseReason: string | null;
    },
  ): Promise<Quotation> {
    const previousStatus = quotation.status;
    const saved = await this.quotationsRepository.mergeAndSave(quotation, {
      status: input.toStatus,
      respondedAt: input.respondedAt,
      responseSource: QuotationResponseSource.SHARE_LINK,
      responderName: input.responderName,
      responseReason: input.toStatus === QuotationStatus.REJECTED ? input.responseReason : null,
    });

    await this.auditService.record({
      actorUserId: null,
      action:
        input.toStatus === QuotationStatus.ACCEPTED
          ? 'quotation.accepted'
          : 'quotation.rejected',
      entityType: 'quotation',
      entityId: quotation.id,
      oldValue: { status: previousStatus },
      newValue: {
        status: input.toStatus,
        responseSource: QuotationResponseSource.SHARE_LINK,
        responderName: input.responderName,
        ...(input.toStatus === QuotationStatus.REJECTED && input.responseReason
          ? { responseReason: input.responseReason }
          : {}),
        respondedAt: input.respondedAt.toISOString(),
      },
    });

    return saved;
  }

  async getPdfDownloadUrl(id: string): Promise<{ url: string }> {
    const quotation = await this.findById(id);
    if (!quotation.pdfStorageKey) {
      throw new BadRequestException('This quotation has not been sent yet, so no PDF exists');
    }
    const url = await this.storageProvider.getSignedDownloadUrl(
      quotation.pdfStorageKey,
      PDF_SIGNED_URL_TTL_SECONDS,
    );
    return { url };
  }

  private async findByIdForUpdate(id: string): Promise<Quotation> {
    const quotation = await this.quotationsRepository.findByIdForUpdate(id);
    if (!quotation) {
      throw new NotFoundException('Quotation not found');
    }
    return quotation;
  }

  private async transition(
    id: string,
    to: QuotationStatus,
    actorUserId: string | null,
  ): Promise<Quotation> {
    const quotation = await this.findByIdForUpdate(id);
    assertValidQuotationTransition(quotation.status, to);
    const previousStatus = quotation.status;
    const isAnswer = to === QuotationStatus.ACCEPTED || to === QuotationStatus.REJECTED;
    const respondedAt = isAnswer ? new Date() : quotation.respondedAt;

    const saved = await this.quotationsRepository.mergeAndSave(quotation, {
      status: to,
      respondedAt,
      ...(isAnswer
        ? {
            responseSource: QuotationResponseSource.STAFF,
            responderName: null,
            responseReason: null,
          }
        : {}),
    });

    if (isAnswer) {
      await this.auditService.record({
        actorUserId,
        action: to === QuotationStatus.ACCEPTED ? 'quotation.accepted' : 'quotation.rejected',
        entityType: 'quotation',
        entityId: quotation.id,
        oldValue: { status: previousStatus },
        newValue: {
          status: to,
          responseSource: QuotationResponseSource.STAFF,
          respondedAt: respondedAt?.toISOString() ?? null,
        },
      });
    }

    return saved;
  }

  /**
   * Resolves each line's catalog item (and its tax rule, if any) and
   * snapshots every priced/tax field onto plain data -- nothing here is
   * re-read from `catalog_items`/`tax_rules` once the quotation exists, per
   * docs/architecture/tax-engine.md.
   */
  private async resolveLineItems(
    itemDtos: CreateQuotationItemDto[],
    currencyCode: string,
  ): Promise<{
    lineInputs: TaxLineInput[];
    snapshots: Omit<
      QuotationItem,
      | 'id'
      | 'organizationId'
      | 'quotationId'
      | 'lineTaxableAmount'
      | 'lineTaxAmount'
      | 'lineTotalAmount'
      | 'createdAt'
      | 'updatedAt'
    >[];
  }> {
    const lineInputs: TaxLineInput[] = [];
    const snapshots: Omit<
      QuotationItem,
      | 'id'
      | 'organizationId'
      | 'quotationId'
      | 'lineTaxableAmount'
      | 'lineTaxAmount'
      | 'lineTotalAmount'
      | 'createdAt'
      | 'updatedAt'
    >[] = [];

    for (const [index, itemDto] of itemDtos.entries()) {
      const catalogItem = await this.catalogItemsService.findById(itemDto.catalogItemId);
      if (catalogItem.currencyCode !== currencyCode) {
        throw new BadRequestException(
          `Catalog item "${catalogItem.name}" is priced in ${catalogItem.currencyCode}, not the quotation's currency ${currencyCode}`,
        );
      }

      let taxRules: TaxRuleInput[] = [];
      let taxRuleId: string | null = null;
      let taxRuleName: string | null = null;
      let taxRateBasisPoints = 0;
      let taxIsInclusive = false;

      if (catalogItem.taxRuleId) {
        const taxRule = await this.taxRulesService.findById(catalogItem.taxRuleId);
        taxRuleId = taxRule.id;
        taxRuleName = taxRule.name;
        taxRateBasisPoints = taxRule.rateBasisPoints;
        taxIsInclusive = taxRule.isInclusive;
        taxRules = [
          {
            id: taxRule.id,
            name: taxRule.name,
            rateBasisPoints: taxRule.rateBasisPoints,
            isInclusive: taxRule.isInclusive,
          },
        ];
      }

      const lineAmount = catalogItem.priceAmount * itemDto.quantity;
      lineInputs.push({ amount: lineAmount, taxRules });
      snapshots.push({
        position: index,
        catalogItemId: catalogItem.id,
        name: itemDto.name ?? catalogItem.name,
        description: itemDto.description ?? catalogItem.description,
        quantity: itemDto.quantity,
        unitPriceAmount: catalogItem.priceAmount,
        lineAmount,
        taxRuleId,
        taxRuleName,
        taxRateBasisPoints,
        taxIsInclusive,
      });
    }

    return { lineInputs, snapshots };
  }

  private async saveItems(
    quotationId: string,
    snapshots: Awaited<ReturnType<typeof this.resolveLineItems>>['snapshots'],
    lineResults: ReturnType<TaxCalculationService['calculate']>['lines'],
  ): Promise<QuotationItem[]> {
    const items: QuotationItem[] = [];
    for (const [index, snapshot] of snapshots.entries()) {
      const lineResult = lineResults[index];
      items.push(
        await this.quotationItemsRepository.create({
          quotationId,
          ...snapshot,
          lineTaxableAmount: lineResult.taxableAmount,
          lineTaxAmount: lineResult.taxTotal,
          lineTotalAmount: lineResult.total,
        }),
      );
    }
    return items;
  }
}

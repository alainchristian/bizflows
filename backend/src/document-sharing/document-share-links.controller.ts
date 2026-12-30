import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { EmailVerifiedGuard } from '../common/guards/email-verified.guard.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { DocumentShareLinksService } from './document-share-links.service.js';

@Controller()
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class DocumentShareLinksController {
  constructor(private readonly shareLinksService: DocumentShareLinksService) {}

  @RequirePermission(Permission.INVOICING_INVOICES_VIEW)
  @Get('invoicing/invoices/:id/share-link')
  getInvoiceShareLink(@Param('id', ParseUUIDPipe) id: string) {
    return this.shareLinksService.getInvoiceShareLink(id);
  }

  @UseGuards(EmailVerifiedGuard)
  @RequirePermission(Permission.INVOICING_INVOICES_SEND)
  @Post('invoicing/invoices/:id/share-link')
  createInvoiceShareLink(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.shareLinksService.createInvoiceShareLink(id, user.sub);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_SEND)
  @Delete('invoicing/invoices/:id/share-link')
  revokeInvoiceShareLink(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.shareLinksService.revokeInvoiceShareLink(id, user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_VIEW)
  @Get('sales/quotations/:id/share-link')
  getQuotationShareLink(@Param('id', ParseUUIDPipe) id: string) {
    return this.shareLinksService.getQuotationShareLink(id);
  }

  @UseGuards(EmailVerifiedGuard)
  @RequirePermission(Permission.SALES_QUOTATIONS_SEND)
  @Post('sales/quotations/:id/share-link')
  createQuotationShareLink(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.shareLinksService.createQuotationShareLink(id, user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_SEND)
  @Delete('sales/quotations/:id/share-link')
  revokeQuotationShareLink(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.shareLinksService.revokeQuotationShareLink(id, user.sub);
  }
}

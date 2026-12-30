import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { EmailVerifiedGuard } from '../common/guards/email-verified.guard.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { ConvertQuotationDto } from './dto/convert-quotation.dto.js';
import { CreateInvoiceDto } from './dto/create-invoice.dto.js';
import { UpdateInvoiceDto } from './dto/update-invoice.dto.js';
import { InvoicesService } from './invoices.service.js';

@Controller('invoicing/invoices')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @RequirePermission(Permission.INVOICING_INVOICES_VIEW)
  @Get()
  list() {
    return this.invoicesService.list();
  }

  @RequirePermission(Permission.INVOICING_INVOICES_VIEW)
  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoicesService.findDetailById(id);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_VIEW)
  @Get(':id/pdf')
  getPdfDownloadUrl(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoicesService.getPdfDownloadUrl(id);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_CREATE)
  @Post()
  create(@Body() dto: CreateInvoiceDto) {
    return this.invoicesService.create(dto);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_CREATE)
  @Post('from-quotation/:quotationId')
  convertFromQuotation(
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @Body() dto: ConvertQuotationDto,
  ) {
    return this.invoicesService.convertFromQuotation(quotationId, dto);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_CREATE)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInvoiceDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.invoicesService.update(id, dto, user.sub);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_SEND)
  @Post(':id/issue')
  issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.invoicesService.issue(id, user.sub);
  }

  @UseGuards(EmailVerifiedGuard)
  @RequirePermission(Permission.INVOICING_INVOICES_SEND)
  @Post(':id/send')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.invoicesService.send(id, user.sub);
  }

  @RequirePermission(Permission.INVOICING_INVOICES_MANAGE)
  @Post(':id/void')
  void(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.invoicesService.void(id, user.sub);
  }
}

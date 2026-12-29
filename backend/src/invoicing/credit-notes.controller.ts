import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { CreditNotesService } from './credit-notes.service.js';
import { CreateCreditNoteDto } from './dto/create-credit-note.dto.js';

@Controller('invoicing/invoices/:invoiceId/credit-notes')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class CreditNotesController {
  constructor(private readonly creditNotesService: CreditNotesService) {}

  @RequirePermission(Permission.INVOICING_CREDIT_NOTES_VIEW)
  @Get()
  list(@Param('invoiceId', ParseUUIDPipe) invoiceId: string) {
    return this.creditNotesService.listForInvoice(invoiceId);
  }

  @RequirePermission(Permission.INVOICING_CREDIT_NOTES_CREATE)
  @Post()
  create(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() dto: CreateCreditNoteDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.creditNotesService.create(invoiceId, dto, user.sub);
  }
}

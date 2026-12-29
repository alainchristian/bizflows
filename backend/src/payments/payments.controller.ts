import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { RefundPaymentDto } from './dto/refund-payment.dto.js';
import { PaymentsService } from './payments.service.js';

@Controller('payments')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  @RequirePermission(Permission.PAYMENTS_PAYMENTS_VIEW)
  findAll() {
    return this.paymentsService.findAll();
  }

  @Get('invoice/:invoiceId')
  @RequirePermission(Permission.PAYMENTS_PAYMENTS_VIEW)
  listForInvoice(@Param('invoiceId', ParseUUIDPipe) invoiceId: string) {
    return this.paymentsService.listForInvoice(invoiceId);
  }

  @Get(':id')
  @RequirePermission(Permission.PAYMENTS_PAYMENTS_VIEW)
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.findById(id);
  }

  @Post()
  @RequirePermission(Permission.PAYMENTS_PAYMENTS_CREATE)
  record(
    @Body() dto: CreatePaymentDto,
    @CurrentUser() user: JwtPayload,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentsService.record(dto, user.sub, idempotencyKey);
  }

  @Post('invoice/:invoiceId/link')
  @RequirePermission(Permission.PAYMENTS_PAYMENTS_CREATE)
  createPaymentLink(@Param('invoiceId', ParseUUIDPipe) invoiceId: string) {
    return this.paymentsService.createPaymentLink(invoiceId);
  }

  @Post(':id/refund')
  @RequirePermission(Permission.PAYMENTS_PAYMENTS_REFUND)
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundPaymentDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.paymentsService.refund(id, dto, user.sub);
  }
}

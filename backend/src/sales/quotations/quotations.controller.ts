import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { EmailVerifiedGuard } from '../../common/guards/email-verified.guard.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../../common/guards/permission.guard.js';
import { Permission } from '../../common/permissions/permission.enum.js';
import type { JwtPayload } from '../../common/types/jwt-payload.type.js';
import { CreateQuotationDto } from './dto/create-quotation.dto.js';
import { MarkAllAnswersSeenDto } from './dto/mark-all-answers-seen.dto.js';
import { UpdateQuotationDto } from './dto/update-quotation.dto.js';
import { QuotationsService } from './quotations.service.js';

@Controller('sales/quotations')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class QuotationsController {
  constructor(private readonly quotationsService: QuotationsService) {}

  @RequirePermission(Permission.SALES_QUOTATIONS_VIEW)
  @Get()
  list() {
    return this.quotationsService.list();
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_VIEW)
  @Get('unseen-answers')
  listUnseenCustomerAnswers(@CurrentUser() user: JwtPayload) {
    return this.quotationsService.listUnseenCustomerAnswers(user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)
  @Post('unseen-answers/mark-all-seen')
  @HttpCode(HttpStatus.OK)
  markAllResponsesSeen(
    @Body() dto: MarkAllAnswersSeenDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.quotationsService.markAllResponsesSeen(dto.upToQuotationId, user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_VIEW)
  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotationsService.findDetailById(id);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_VIEW)
  @Get(':id/pdf')
  getPdfDownloadUrl(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotationsService.getPdfDownloadUrl(id);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_CREATE)
  @Post()
  create(@Body() dto: CreateQuotationDto) {
    return this.quotationsService.create(dto);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateQuotationDto) {
    return this.quotationsService.update(id, dto);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_SEND)
  @Post(':id/issue')
  issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.quotationsService.issue(id, user.sub);
  }

  @UseGuards(EmailVerifiedGuard)
  @RequirePermission(Permission.SALES_QUOTATIONS_SEND)
  @Post(':id/send')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.quotationsService.send(id, user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)
  @Post(':id/accept')
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.quotationsService.accept(id, user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)
  @Post(':id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.quotationsService.reject(id, user.sub);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)
  @Post(':id/expire')
  expire(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotationsService.expire(id);
  }

  @RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)
  @Post(':id/mark-response-seen')
  @HttpCode(HttpStatus.OK)
  markResponseSeen(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.quotationsService.markResponseSeen(id, user.sub);
  }
}

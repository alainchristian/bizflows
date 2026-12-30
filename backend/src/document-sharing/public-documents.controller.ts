import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { DocumentShareLinksService } from './document-share-links.service.js';
import {
  AcceptPublicQuotationDto,
  DeclinePublicQuotationDto,
} from './dto/respond-public-quotation.dto.js';

/**
 * Unauthenticated endpoints for customer-facing shared document links.
 * Rate-limited per client IP using the dedicated `publicShare` throttler
 * (independent of auth limits). Security headers (`Cache-Control: no-store`,
 * `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`) are applied to all
 * responses (200, 400, 404, 409, 429) by `PublicDocumentHeadersMiddleware`.
 */
@Controller('public/documents')
@UseGuards(ThrottlerGuard)
@SkipThrottle({ auth: true, refresh: true })
export class PublicDocumentsController {
  constructor(private readonly shareLinksService: DocumentShareLinksService) {}

  @Get(':token')
  getDocument(@Param('token') token: string) {
    return this.shareLinksService.getPublicDocument(token);
  }

  @Get(':token/pdf')
  async getDocumentPdf(
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { buffer, filename } = await this.shareLinksService.getPublicDocumentPdf(token);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(buffer);
  }

  @Post(':token/accept')
  @HttpCode(HttpStatus.OK)
  acceptQuotation(@Param('token') token: string, @Body() dto: AcceptPublicQuotationDto) {
    return this.shareLinksService.acceptPublicQuotation(token, dto);
  }

  @Post(':token/decline')
  @HttpCode(HttpStatus.OK)
  declineQuotation(@Param('token') token: string, @Body() dto: DeclinePublicQuotationDto) {
    return this.shareLinksService.declinePublicQuotation(token, dto);
  }
}

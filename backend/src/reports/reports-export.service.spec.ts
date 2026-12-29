import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ReportExportType } from './dto/report-export-query.dto.js';
import { ReportDatePreset } from './dto/report-query.dto.js';
import { ReportsExportService } from './reports-export.service.js';
import { ReportsService } from './reports.service.js';

describe('ReportsExportService', () => {
  function createHarness(maxRows = 50_000) {
    const reportsRepository = {
      getRevenueByInvoice: vi.fn(),
      getReceivablesInvoices: vi.fn(),
    };
    const organizationsService = {
      getCurrentOrganization: vi.fn().mockResolvedValue({ id: 'org-1', baseCurrency: 'USD' }),
    };
    const auditService = {
      record: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    };
    const reportsService = new ReportsService(
      reportsRepository as never,
      organizationsService as never,
    );
    const exportService = new ReportsExportService(
      reportsService,
      reportsRepository as never,
      organizationsService as never,
      auditService as never,
      maxRows,
    );
    return { exportService, reportsRepository, auditService };
  }

  it('E1 & E2: fetches all rows in one query (page 1, limit maxRows + 1) and rejects with 400 when rows exceed maxRows', async () => {
    const { exportService, reportsRepository, auditService } = createHarness(3);
    const makeRow = (i: number) => ({
      invoiceId: `inv-${i}`,
      invoiceNumber: `INV-${String(i + 1).padStart(4, '0')}`,
      customerId: 'cust-1',
      customerName: 'Acme',
      status: 'sent',
      issuedAt: '2026-12-01T00:00:00.000Z',
      dueDate: '2026-12-31',
      subtotalAmount: 10000,
      taxTotalAmount: 0,
      totalAmount: 10000,
    });

    // 4 rows > maxRows (3) -> must reject with 400 and not record an audit entry
    reportsRepository.getRevenueByInvoice.mockResolvedValueOnce({
      total: 4,
      rows: [makeRow(0), makeRow(1), makeRow(2), makeRow(3)],
    });

    await expect(
      exportService.buildCsvExport(
        { type: ReportExportType.REVENUE, preset: ReportDatePreset.THIS_MONTH },
        'user-1',
      ),
    ).rejects.toThrow(BadRequestException);

    expect(reportsRepository.getRevenueByInvoice).toHaveBeenCalledTimes(1);
    expect(reportsRepository.getRevenueByInvoice).toHaveBeenCalledWith(
      'USD',
      expect.any(String),
      expect.any(String),
      expect.any(Object),
      1,
      4, // maxRows + 1
    );
    expect(auditService.record).not.toHaveBeenCalled();

    // Exactly 3 rows === maxRows -> succeeds with all 3 rows
    reportsRepository.getRevenueByInvoice.mockResolvedValueOnce({
      total: 3,
      rows: [makeRow(0), makeRow(1), makeRow(2)],
    });
    const result = await exportService.buildCsvExport(
      { type: ReportExportType.REVENUE, preset: ReportDatePreset.THIS_MONTH },
      'user-1',
    );
    expect(result.buffer.toString('utf8').split('\r\n').filter(Boolean)).toHaveLength(4); // header + 3 rows
    expect(auditService.record).toHaveBeenCalledTimes(1);
  });

  it('E4: clamps negative daysOverdue to 0 in receivables CSV', async () => {
    const { exportService, reportsRepository } = createHarness();
    reportsRepository.getReceivablesInvoices.mockResolvedValueOnce({
      total: 2,
      rows: [
        {
          invoiceId: 'inv-future',
          invoiceNumber: 'INV-0001',
          customerId: 'cust-1',
          customerName: 'Future Co',
          status: 'sent',
          issuedAt: '2026-12-01T00:00:00.000Z',
          dueDate: '2027-01-15',
          totalAmount: 10000,
          creditedAmount: 0,
          paidAmount: 0,
          outstandingAmount: 10000,
          daysOverdue: -17,
          agingBucket: 'not_yet_due',
        },
        {
          invoiceId: 'inv-past',
          invoiceNumber: 'INV-0002',
          customerId: 'cust-1',
          customerName: 'Late Co',
          status: 'overdue',
          issuedAt: '2026-11-01T00:00:00.000Z',
          dueDate: '2026-11-15',
          totalAmount: 10000,
          creditedAmount: 0,
          paidAmount: 0,
          outstandingAmount: 10000,
          daysOverdue: 12,
          agingBucket: 'days_1_30',
        },
      ],
    });

    const { buffer } = await exportService.buildCsvExport(
      { type: ReportExportType.RECEIVABLES, asOf: '2026-12-29' },
      'user-1',
    );
    const lines = buffer.toString('utf8').replace(/^\uFEFF/, '').split('\r\n').filter(Boolean);
    expect(lines[1].split(',')[5]).toBe('0');
    expect(lines[2].split(',')[5]).toBe('12');
  });
});

import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { ReportExportType } from './dto/report-export-query.dto.js';
import { ReportDatePreset } from './dto/report-query.dto.js';
import { ReportsExportService } from './reports-export.service.js';
import { ReportsService } from './reports.service.js';

describe('ReportsExportService', () => {
  it('destroys the response stream (never calling end) if a mid-stream chunk fails', async () => {
    const reportsRepository = {
      getRevenueByInvoice: vi
        .fn()
        .mockResolvedValueOnce({
          total: 250,
          rows: Array.from({ length: 200 }, (_, i) => ({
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
          })),
        })
        .mockRejectedValueOnce(new Error('DB connection dropped mid-stream')),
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
    );

    const res = {
      setHeader: vi.fn(),
      write: vi.fn().mockReturnValue(true),
      end: vi.fn(),
      destroy: vi.fn(),
    };

    await exportService.streamCsvExport(
      { type: ReportExportType.REVENUE, preset: ReportDatePreset.THIS_MONTH },
      'user-1',
      res as never,
    );

    expect(res.destroy).toHaveBeenCalledTimes(1);
    expect(res.end).not.toHaveBeenCalled();
  });
});

import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ReportsCacheService } from '../../common/cache/reports-cache.service.js';
import { SystemDataSourceService } from '../../common/database/system-data-source.service.js';

interface EligibleInvoiceRow {
  id: string;
  organization_id: string;
  status: string;
}

/**
 * The scheduled overdue-invoice check's actual domain logic -- runs
 * across every organization at once (there is no per-request tenant
 * context for a scheduled job to key off), via `SystemDataSourceService`
 * (the one RLS-bypassing connection in this codebase). See
 * docs/architecture/scheduled-jobs.md for why this needs the system role
 * at all, and for the "safe under multiple worker instances" mechanism
 * this uses (`FOR UPDATE SKIP LOCKED`).
 *
 * Deliberately a plain injectable service, not something that only the
 * BullMQ processor can reach -- so a test can call `run()` directly
 * (including twice in a row, or concurrently, to prove idempotency)
 * without needing a real queue/worker in the loop at all.
 */
@Injectable()
export class OverdueInvoicesService {
  private readonly logger = new Logger(OverdueInvoicesService.name);

  constructor(
    private readonly systemDataSource: SystemDataSourceService,
    @Optional() private readonly reportsCache?: ReportsCacheService,
  ) {}

  async run(): Promise<{ transitionedIds: string[] }> {
    const affectedOrgIds = new Set<string>();
    const transitionedIds = await this.systemDataSource.transaction(async (query) => {
      // FOR UPDATE SKIP LOCKED: if a second worker (or a second overlapping
      // tick of this same job) runs concurrently, it locks and processes a
      // disjoint set of rows -- whichever rows this transaction already
      // locked are simply skipped there, never double-transitioned. This
      // is the "database-level locking... safe under multiple worker
      // instances" mechanism the blueprint (Section 36) calls for.
      const eligible: EligibleInvoiceRow[] = await query(
        `SELECT id, organization_id, status FROM invoices
         WHERE status IN ('sent', 'partially_paid') AND due_date < CURRENT_DATE
         FOR UPDATE SKIP LOCKED`,
      );

      const ids: string[] = [];
      for (const invoice of eligible) {
        await query(
          `UPDATE invoices SET status = 'overdue', updated_at = now() WHERE id = $1`,
          [invoice.id],
        );
        await query(
          `INSERT INTO audit_logs
             (id, organization_id, actor_user_id, action, entity_type, entity_id, old_value, new_value, created_at)
           VALUES ($1, $2, NULL, 'invoice.status_changed', 'invoice', $3, $4, $5, now())`,
          [
            randomUUID(),
            invoice.organization_id,
            invoice.id,
            JSON.stringify({ status: invoice.status }),
            JSON.stringify({ status: 'overdue' }),
          ],
        );
        ids.push(invoice.id);
        affectedOrgIds.add(invoice.organization_id);
      }
      return ids;
    });

    if (transitionedIds.length > 0) {
      this.logger.log(`Transitioned ${transitionedIds.length} invoice(s) to overdue`);
      await Promise.all(
        Array.from(affectedOrgIds, (orgId) => this.reportsCache?.invalidateOrganization(orgId)),
      );
    }
    return { transitionedIds };
  }
}

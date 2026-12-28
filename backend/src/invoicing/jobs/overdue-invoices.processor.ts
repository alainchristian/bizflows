import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { OverdueInvoicesService } from './overdue-invoices.service.js';

export const OVERDUE_INVOICES_QUEUE = 'invoicing';
export const CHECK_OVERDUE_JOB_NAME = 'check-overdue-invoices';

/**
 * Thin: the processor's only job is to hand off to
 * `OverdueInvoicesService.run()`, which is where all the actual logic
 * (and all of its tests) live. Running in-process with the API for now
 * (see docs/architecture/scheduled-jobs.md for the extraction point to a
 * separate worker process the blueprint describes).
 */
@Processor(OVERDUE_INVOICES_QUEUE)
export class OverdueInvoicesProcessor extends WorkerHost {
  constructor(private readonly overdueInvoicesService: OverdueInvoicesService) {
    super();
  }

  async process(job: Job): Promise<{ transitionedIds: string[] }> {
    if (job.name !== CHECK_OVERDUE_JOB_NAME) {
      return { transitionedIds: [] };
    }
    return this.overdueInvoicesService.run();
  }
}

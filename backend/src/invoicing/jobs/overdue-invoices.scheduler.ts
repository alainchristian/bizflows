import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { CHECK_OVERDUE_JOB_NAME, OVERDUE_INVOICES_QUEUE } from './overdue-invoices.processor.js';

/**
 * Registers the repeatable job once at boot via BullMQ's Job Scheduler API
 * (`upsertJobScheduler`, not the older per-job `repeat` option, which
 * bullmq 6.x removed from `Queue.add`). "Upsert" is the operative word:
 * calling this with the same `jobSchedulerId` again -- on every app
 * restart, or from a second running instance of this same service --
 * updates/keeps the existing schedule rather than creating a second one.
 * That's what makes this registration itself safe under multiple app
 * instances, distinct from (but complementing) `OverdueInvoicesService.run()`'s
 * own `FOR UPDATE SKIP LOCKED` safety for the job's actual execution.
 */
@Injectable()
export class OverdueInvoicesScheduler implements OnModuleInit {
  private readonly logger = new Logger(OverdueInvoicesScheduler.name);

  constructor(
    @InjectQueue(OVERDUE_INVOICES_QUEUE) private readonly queue: Queue,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    const pattern = this.config.get<string>('OVERDUE_CHECK_CRON')!;
    await this.queue.upsertJobScheduler(
      'check-overdue-invoices-repeat',
      { pattern, immediately: true },
      { name: CHECK_OVERDUE_JOB_NAME },
    );
    this.logger.log(`Overdue-invoice check scheduled (cron: "${pattern}")`);
  }
}

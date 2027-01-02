import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Caps the number of simultaneous synchronous document email sends (`invoice.send`
 * and `quotation.send`) strictly below `DB_POOL_MAX`.
 *
 * Why a concurrency cap instead of releasing the DB connection during SMTP:
 * `send()` holds a `FOR UPDATE` row lock across PDF generation, storage upload,
 * SMTP delivery, and the status/emailed_at update so a failed SMTP call rolls
 * back cleanly and two concurrent sends on the same draft can never double-send.
 * Bounding concurrent document sends strictly below `DB_POOL_MAX` guarantees that
 * even if the SMTP server hangs on every connection, excess sends fail fast with
 * `503 Service Unavailable` (releasing their DB connection immediately) and
 * login / ordinary requests always have free pool connections.
 */
@Injectable()
export class DocumentEmailLimiterService {
  private readonly maxConcurrent: number;
  private inFlight = 0;

  constructor(configService: ConfigService) {
    const rawPoolMax = Number(configService.get<number | string>('DB_POOL_MAX', 10));
    const dbPoolMax = Number.isFinite(rawPoolMax) && rawPoolMax > 0 ? Math.floor(rawPoolMax) : 10;
    const rawConfigured = configService.get<number | string | undefined>(
      'EMAIL_SEND_MAX_CONCURRENT',
    );
    const configured =
      rawConfigured !== undefined && rawConfigured !== '' && Number.isFinite(Number(rawConfigured))
        ? Math.floor(Number(rawConfigured))
        : undefined;
    const safeDefault = Math.max(1, Math.min(Math.floor(dbPoolMax / 2), dbPoolMax - 2));
    const upperBound = Math.max(1, dbPoolMax - 1);
    this.maxConcurrent =
      configured !== undefined
        ? Math.max(1, Math.min(configured, upperBound))
        : Math.min(safeDefault, upperBound);
  }

  get limit(): number {
    return this.maxConcurrent;
  }

  get activeCount(): number {
    return this.inFlight;
  }

  async runWithSlot<T>(operation: () => Promise<T>): Promise<T> {
    if (this.inFlight >= this.maxConcurrent) {
      throw new ServiceUnavailableException(
        'Email delivery is currently busy. Please try again in a moment.',
      );
    }
    this.inFlight += 1;
    try {
      return await operation();
    } finally {
      this.inFlight -= 1;
    }
  }
}

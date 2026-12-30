import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Configures Express's `trust proxy` setting from `TRUST_PROXY_HOPS`.
 * - 0 (default): `trust proxy` is disabled (`false`), so `X-Forwarded-For` is ignored.
 * - N > 0: trusts N reverse-proxy hops, so `req.ip` resolves to the client IP N hops back.
 */
export function configureTrustProxy(app: NestExpressApplication): void {
  const config = app.get(ConfigService);
  const hops = config.get<number>('TRUST_PROXY_HOPS', 0);
  app.set('trust proxy', hops > 0 ? hops : false);
}

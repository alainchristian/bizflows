import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

export function buildCorsOptions(): CorsOptions {
  return {
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(','),
    exposedHeaders: ['Content-Disposition'],
  };
}

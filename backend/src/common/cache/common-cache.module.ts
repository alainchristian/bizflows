import { Global, Module } from '@nestjs/common';
import { ReportsCacheService } from './reports-cache.service.js';

@Global()
@Module({
  providers: [ReportsCacheService],
  exports: [ReportsCacheService],
})
export class CommonCacheModule {}

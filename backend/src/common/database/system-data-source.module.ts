import { Module } from '@nestjs/common';
import { SystemDataSourceService } from './system-data-source.service.js';

@Module({
  providers: [SystemDataSourceService],
  exports: [SystemDataSourceService],
})
export class SystemDataSourceModule {}

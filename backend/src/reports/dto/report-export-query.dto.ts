import { IsEnum } from 'class-validator';
import { ReportQueryDto } from './report-query.dto.js';

export enum ReportExportType {
  REVENUE = 'revenue',
  COLLECTIONS = 'collections',
  RECEIVABLES = 'receivables',
  RECEIVABLES_AGING = 'receivables_aging',
  CUSTOMERS = 'customers',
  TAXES = 'taxes',
  EXPENSES = 'expenses',
}

export class ReportExportQueryDto extends ReportQueryDto {
  @IsEnum(ReportExportType, {
    message:
      'type must be one of revenue, collections, receivables, receivables_aging, customers, taxes, expenses',
  })
  type!: ReportExportType;
}

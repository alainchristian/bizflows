import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.validation.js';
import { Membership } from './common/memberships/entities/membership.entity.js';
import { RejectUnsafeTextMiddleware } from './common/middleware/reject-unsafe-text.middleware.js';
import { TenantContextMiddleware } from './common/tenant-context/tenant-context.middleware.js';
import { TenantContextModule } from './common/tenant-context/tenant-context.module.js';
import { CrmModule } from './crm/crm.module.js';
import { Contact } from './crm/entities/contact.entity.js';
import { CustomerNote } from './crm/entities/customer-note.entity.js';
import { Customer } from './crm/entities/customer.entity.js';
import { Lead } from './crm/entities/lead.entity.js';
import { HealthModule } from './health/health.module.js';
import { AuditLog } from './audit/entities/audit-log.entity.js';
import { AuthActionToken } from './auth/entities/auth-action-token.entity.js';
import { DocumentSharingModule } from './document-sharing/document-sharing.module.js';
import { DocumentShareLink } from './document-sharing/entities/document-share-link.entity.js';
import { PublicDocumentHeadersMiddleware } from './document-sharing/public-document-headers.middleware.js';
import { PublicDocumentsController } from './document-sharing/public-documents.controller.js';
import { ExpenseCategory } from './expenses/entities/expense-category.entity.js';
import { Expense } from './expenses/entities/expense.entity.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { CreditNote } from './invoicing/entities/credit-note.entity.js';
import { InvoiceItem } from './invoicing/entities/invoice-item.entity.js';
import { Invoice } from './invoicing/entities/invoice.entity.js';
import { InvoicingModule } from './invoicing/invoicing.module.js';
import { Payment } from './payments/entities/payment.entity.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { OrganizationSettings } from './organizations/entities/organization-settings.entity.js';
import { Organization } from './organizations/entities/organization.entity.js';
import { Invitation } from './organizations/invitations/entities/invitation.entity.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { CatalogItem } from './sales/entities/catalog-item.entity.js';
import { TaxRule } from './sales/entities/tax-rule.entity.js';
import { QuotationItem } from './sales/quotations/entities/quotation-item.entity.js';
import { Quotation } from './sales/quotations/entities/quotation.entity.js';
import { SalesModule } from './sales/sales.module.js';
import { User } from './users/entities/user.entity.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
      validate: validateEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          {
            name: 'auth',
            ttl: config.get<number>('AUTH_THROTTLE_TTL_MS', 60_000),
            limit: config.get<number>('AUTH_THROTTLE_LIMIT', 10),
          },
          {
            name: 'refresh',
            ttl: config.get<number>('AUTH_REFRESH_THROTTLE_TTL_MS', 60_000),
            limit: config.get<number>('AUTH_REFRESH_THROTTLE_LIMIT', 60),
          },
          {
            name: 'publicShare',
            ttl: config.get<number>('PUBLIC_SHARE_THROTTLE_TTL_MS', 60_000),
            limit: config.get<number>('PUBLIC_SHARE_THROTTLE_LIMIT', 30),
          },
        ],
      }),
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.get<string>('DATABASE_URL'),
        extra: {
          max: config.get<number>('DB_POOL_MAX', 10),
          connectionTimeoutMillis: config.get<number>('DB_POOL_CONNECTION_TIMEOUT_MS', 5_000),
        },
        entities: [
          User,
          Organization,
          OrganizationSettings,
          Membership,
          Invitation,
          Lead,
          Customer,
          Contact,
          CustomerNote,
          CatalogItem,
          TaxRule,
          Quotation,
          QuotationItem,
          Invoice,
          InvoiceItem,
          CreditNote,
          Payment,
          AuditLog,
          AuthActionToken,
          DocumentShareLink,
          ExpenseCategory,
          Expense,
        ],
        synchronize: false,
      }),
    }),
    TenantContextModule,
    HealthModule,
    UsersModule,
    AuthModule,
    OrganizationsModule,
    CrmModule,
    SalesModule,
    InvoicingModule,
    PaymentsModule,
    ReportsModule,
    PlatformModule,
    DocumentSharingModule,
    ExpensesModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(PublicDocumentHeadersMiddleware)
      .forRoutes(PublicDocumentsController);

    // Reject NUL characters and unpaired surrogates centrally across all
    // tenant, platform, and public routes before any DB transaction opens.
    consumer
      .apply(RejectUnsafeTextMiddleware)
      .forRoutes('{*path}');

    // These are the only routes that need no per-request transaction/tenant
    // context: they run before a user is authenticated (or, for health,
    // don't touch tenant data at all). Every other route -- including
    // /auth/me, which already requires JwtAuthGuard -- gets one, since
    // JwtAuthGuard itself needs the tenant context to record the current
    // user for RLS.
    consumer
      .apply(TenantContextMiddleware)
      .exclude(
        { path: 'api/v1', method: RequestMethod.GET },
        { path: 'api/v1/health', method: RequestMethod.GET },
        { path: 'api/v1/auth/register', method: RequestMethod.POST },
        { path: 'api/v1/auth/login', method: RequestMethod.POST },
        { path: 'api/v1/auth/refresh', method: RequestMethod.POST },
        { path: 'api/v1/auth/forgot-password', method: RequestMethod.POST },
        { path: 'api/v1/auth/reset-password', method: RequestMethod.POST },
        { path: 'api/v1/auth/verify-email', method: RequestMethod.POST },
        // Signed local-storage download links (STORAGE_DRIVER=local) --
        // authorized by their HMAC signature, like a presigned S3 URL.
        { path: 'api/v1/files/local', method: RequestMethod.GET },
        // Platform admin API -- completely isolated from tenant context and
        // uses its own `bizflow_platform` database connection.
        { path: 'api/v1/platform', method: RequestMethod.ALL },
        { path: 'api/v1/platform/{*path}', method: RequestMethod.ALL },
      )
      .forRoutes('{*path}');
  }
}

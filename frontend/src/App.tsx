import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { RequireAuth } from './components/RequireAuth.tsx'
import { AppLayout } from './layout/AppLayout.tsx'
import { AuthLayout } from './layout/AuthLayout.tsx'
import { HomePage } from './pages/HomePage.tsx'

// Route-level code splitting: keeps the initial landing bundle lean and
// isolates the 8 design-guidelines reference screens from production routes.
const DesignGuidelinesLayout = lazy(() =>
  import('./design-guidelines/DesignGuidelinesLayout.tsx').then((m) => ({
    default: m.DesignGuidelinesLayout,
  })),
)
const SystemOverviewScreen = lazy(() =>
  import('./design-guidelines/screens/SystemOverviewScreen.tsx').then((m) => ({
    default: m.SystemOverviewScreen,
  })),
)
const ComponentLibraryScreen = lazy(() =>
  import('./design-guidelines/screens/ComponentLibraryScreen.tsx').then((m) => ({
    default: m.ComponentLibraryScreen,
  })),
)
const DashboardGuidelinesScreen = lazy(() =>
  import('./design-guidelines/screens/DashboardGuidelinesScreen.tsx').then((m) => ({
    default: m.DashboardGuidelinesScreen,
  })),
)
const DataManagementScreen = lazy(() =>
  import('./design-guidelines/screens/DataManagementScreen.tsx').then((m) => ({
    default: m.DataManagementScreen,
  })),
)
const FormsGuidelinesScreen = lazy(() =>
  import('./design-guidelines/screens/FormsGuidelinesScreen.tsx').then((m) => ({
    default: m.FormsGuidelinesScreen,
  })),
)
const DetailPagesScreen = lazy(() =>
  import('./design-guidelines/screens/DetailPagesScreen.tsx').then((m) => ({
    default: m.DetailPagesScreen,
  })),
)
const ResponsiveDesignScreen = lazy(() =>
  import('./design-guidelines/screens/ResponsiveDesignScreen.tsx').then((m) => ({
    default: m.ResponsiveDesignScreen,
  })),
)
const DarkThemeScreen = lazy(() =>
  import('./design-guidelines/screens/DarkThemeScreen.tsx').then((m) => ({
    default: m.DarkThemeScreen,
  })),
)

const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage.tsx').then((m) => ({ default: m.LoginPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('./pages/auth/ForgotPasswordPage.tsx').then((m) => ({ default: m.ForgotPasswordPage })),
)
const ResetPasswordPage = lazy(() =>
  import('./pages/auth/ResetPasswordPage.tsx').then((m) => ({ default: m.ResetPasswordPage })),
)
const VerifyEmailPage = lazy(() =>
  import('./pages/auth/VerifyEmailPage.tsx').then((m) => ({ default: m.VerifyEmailPage })),
)
const RegisterPage = lazy(() =>
  import('./pages/auth/RegisterPage.tsx').then((m) => ({ default: m.RegisterPage })),
)
const InvitationAcceptPage = lazy(() =>
  import('./pages/invitations/InvitationAcceptPage.tsx').then((m) => ({
    default: m.InvitationAcceptPage,
  })),
)
const OverviewPage = lazy(() =>
  import('./pages/OverviewPage.tsx').then((m) => ({ default: m.OverviewPage })),
)
const ReportsPage = lazy(() =>
  import('./pages/reports/ReportsPage.tsx').then((m) => ({ default: m.ReportsPage })),
)
const AccountPage = lazy(() =>
  import('./pages/AccountPage.tsx').then((m) => ({ default: m.AccountPage })),
)
const CreateOrganizationPage = lazy(() =>
  import('./pages/organizations/CreateOrganizationPage.tsx').then((m) => ({
    default: m.CreateOrganizationPage,
  })),
)
const TeamPage = lazy(() =>
  import('./pages/team/TeamPage.tsx').then((m) => ({ default: m.TeamPage })),
)
const LeadsPage = lazy(() =>
  import('./pages/crm/LeadsPage.tsx').then((m) => ({ default: m.LeadsPage })),
)
const CustomersPage = lazy(() =>
  import('./pages/crm/CustomersPage.tsx').then((m) => ({ default: m.CustomersPage })),
)
const CustomerDetailPage = lazy(() =>
  import('./pages/crm/CustomerDetailPage.tsx').then((m) => ({ default: m.CustomerDetailPage })),
)
const CatalogPage = lazy(() =>
  import('./pages/catalog/CatalogPage.tsx').then((m) => ({ default: m.CatalogPage })),
)
const TaxRulesPage = lazy(() =>
  import('./pages/tax/TaxRulesPage.tsx').then((m) => ({ default: m.TaxRulesPage })),
)
const QuotationsPage = lazy(() =>
  import('./pages/quotations/QuotationsPage.tsx').then((m) => ({ default: m.QuotationsPage })),
)
const QuotationBuilderPage = lazy(() =>
  import('./pages/quotations/QuotationBuilderPage.tsx').then((m) => ({
    default: m.QuotationBuilderPage,
  })),
)
const QuotationDetailPage = lazy(() =>
  import('./pages/quotations/QuotationDetailPage.tsx').then((m) => ({
    default: m.QuotationDetailPage,
  })),
)
const InvoicesPage = lazy(() =>
  import('./pages/invoicing/InvoicesPage.tsx').then((m) => ({ default: m.InvoicesPage })),
)
const InvoiceBuilderPage = lazy(() =>
  import('./pages/invoicing/InvoiceBuilderPage.tsx').then((m) => ({
    default: m.InvoiceBuilderPage,
  })),
)
const InvoiceDetailPage = lazy(() =>
  import('./pages/invoicing/InvoiceDetailPage.tsx').then((m) => ({ default: m.InvoiceDetailPage })),
)
const PaymentsPage = lazy(() =>
  import('./pages/payments/PaymentsPage.tsx').then((m) => ({ default: m.PaymentsPage })),
)
const ExpensesPage = lazy(() =>
  import('./pages/expenses/ExpensesPage.tsx').then((m) => ({ default: m.ExpensesPage })),
)
const BillingPage = lazy(() =>
  import('./pages/billing/BillingPage.tsx').then((m) => ({ default: m.BillingPage })),
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage.tsx').then((m) => ({ default: m.NotFoundPage })),
)
const PublicDocumentPage = lazy(() =>
  import('./pages/public/PublicDocumentPage.tsx').then((m) => ({
    default: m.PublicDocumentPage,
  })),
)

// Isolated platform admin shell -- lazy-loaded and kept completely separate
// from tenant auth and navigation.
const PlatformLoginPage = lazy(() =>
  import('./platform/PlatformLoginPage.tsx').then((m) => ({ default: m.PlatformLoginPage })),
)
const RequirePlatformAuth = lazy(() =>
  import('./platform/RequirePlatformAuth.tsx').then((m) => ({ default: m.RequirePlatformAuth })),
)
const PlatformLayout = lazy(() =>
  import('./platform/PlatformLayout.tsx').then((m) => ({ default: m.PlatformLayout })),
)
const PlatformOverviewPage = lazy(() =>
  import('./platform/PlatformOverviewPage.tsx').then((m) => ({ default: m.PlatformOverviewPage })),
)
const PlatformAuditLogsPage = lazy(() =>
  import('./platform/PlatformAuditLogsPage.tsx').then((m) => ({
    default: m.PlatformAuditLogsPage,
  })),
)
const PlatformOrganizationsPage = lazy(() =>
  import('./platform/PlatformOrganizationsPage.tsx').then((m) => ({
    default: m.PlatformOrganizationsPage,
  })),
)
const PlatformOrganizationDetailPage = lazy(() =>
  import('./platform/PlatformOrganizationDetailPage.tsx').then((m) => ({
    default: m.PlatformOrganizationDetailPage,
  })),
)
const PlatformPlansPage = lazy(() =>
  import('./platform/PlatformPlansPage.tsx').then((m) => ({
    default: m.PlatformPlansPage,
  })),
)

function RouteFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center text-sm text-[var(--bf-text-muted)]">
      Loading...
    </div>
  )
}

export function App() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route index element={<HomePage />} />
        <Route path="d/:token" element={<PublicDocumentPage />} />

        {/* Dedicated Design Reference Section (separate from business navigation) */}
        <Route path="design-guidelines" element={<DesignGuidelinesLayout />}>
          <Route index element={<SystemOverviewScreen />} />
          <Route path="components" element={<ComponentLibraryScreen />} />
          <Route path="dashboard" element={<DashboardGuidelinesScreen />} />
          <Route path="data-management" element={<DataManagementScreen />} />
          <Route path="forms" element={<FormsGuidelinesScreen />} />
          <Route path="detail-pages" element={<DetailPagesScreen />} />
          <Route path="responsive" element={<ResponsiveDesignScreen />} />
          <Route path="dark-theme" element={<DarkThemeScreen />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="invitations/:id/accept" element={<InvitationAcceptPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route path="overview" element={<OverviewPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="organizations/new" element={<CreateOrganizationPage />} />
            <Route path="team" element={<TeamPage />} />
            <Route path="crm/leads" element={<LeadsPage />} />
            <Route path="crm/customers" element={<CustomersPage />} />
            <Route path="crm/customers/:id" element={<CustomerDetailPage />} />
            <Route path="catalog" element={<CatalogPage />} />
            <Route path="tax-rules" element={<TaxRulesPage />} />
            <Route path="quotations" element={<QuotationsPage />} />
            <Route path="quotations/new" element={<QuotationBuilderPage />} />
            <Route path="quotations/:id" element={<QuotationDetailPage />} />
            <Route path="quotations/:id/edit" element={<QuotationBuilderPage />} />
            <Route path="invoices" element={<InvoicesPage />} />
            <Route path="invoices/new" element={<InvoiceBuilderPage />} />
            <Route path="invoices/:id" element={<InvoiceDetailPage />} />
            <Route path="invoices/:id/edit" element={<InvoiceBuilderPage />} />
            <Route path="payments" element={<PaymentsPage />} />
            <Route path="expenses" element={<ExpensesPage />} />
            <Route path="billing" element={<BillingPage />} />
          </Route>
        </Route>

        <Route path="platform/login" element={<PlatformLoginPage />} />
        <Route path="platform" element={<RequirePlatformAuth />}>
          <Route element={<PlatformLayout />}>
            <Route index element={<PlatformOverviewPage />} />
            <Route path="organizations" element={<PlatformOrganizationsPage />} />
            <Route path="organizations/:id" element={<PlatformOrganizationDetailPage />} />
            <Route path="plans" element={<PlatformPlansPage />} />
            <Route path="audit-logs" element={<PlatformAuditLogsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}

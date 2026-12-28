import { Route, Routes } from 'react-router-dom'
import { RequireAuth } from './components/RequireAuth.tsx'
import { DesignGuidelinesLayout } from './design-guidelines/DesignGuidelinesLayout.tsx'
import { ComponentLibraryScreen } from './design-guidelines/screens/ComponentLibraryScreen.tsx'
import { DarkThemeScreen } from './design-guidelines/screens/DarkThemeScreen.tsx'
import { DashboardGuidelinesScreen } from './design-guidelines/screens/DashboardGuidelinesScreen.tsx'
import { DataManagementScreen } from './design-guidelines/screens/DataManagementScreen.tsx'
import { DetailPagesScreen } from './design-guidelines/screens/DetailPagesScreen.tsx'
import { FormsGuidelinesScreen } from './design-guidelines/screens/FormsGuidelinesScreen.tsx'
import { ResponsiveDesignScreen } from './design-guidelines/screens/ResponsiveDesignScreen.tsx'
import { SystemOverviewScreen } from './design-guidelines/screens/SystemOverviewScreen.tsx'
import { AppLayout } from './layout/AppLayout.tsx'
import { AuthLayout } from './layout/AuthLayout.tsx'
import { AccountPage } from './pages/AccountPage.tsx'
import { LoginPage } from './pages/auth/LoginPage.tsx'
import { RegisterPage } from './pages/auth/RegisterPage.tsx'
import { CatalogPage } from './pages/catalog/CatalogPage.tsx'
import { CustomerDetailPage } from './pages/crm/CustomerDetailPage.tsx'
import { CustomersPage } from './pages/crm/CustomersPage.tsx'
import { LeadsPage } from './pages/crm/LeadsPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { InvitationAcceptPage } from './pages/invitations/InvitationAcceptPage.tsx'
import { InvoiceBuilderPage } from './pages/invoicing/InvoiceBuilderPage.tsx'
import { InvoiceDetailPage } from './pages/invoicing/InvoiceDetailPage.tsx'
import { InvoicesPage } from './pages/invoicing/InvoicesPage.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { CreateOrganizationPage } from './pages/organizations/CreateOrganizationPage.tsx'
import { OverviewPage } from './pages/OverviewPage.tsx'
import { PaymentsPage } from './pages/payments/PaymentsPage.tsx'
import { QuotationBuilderPage } from './pages/quotations/QuotationBuilderPage.tsx'
import { QuotationDetailPage } from './pages/quotations/QuotationDetailPage.tsx'
import { QuotationsPage } from './pages/quotations/QuotationsPage.tsx'
import { TaxRulesPage } from './pages/tax/TaxRulesPage.tsx'
import { TeamPage } from './pages/team/TeamPage.tsx'

export function App() {
  return (
    <Routes>
      <Route index element={<HomePage />} />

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
        <Route path="register" element={<RegisterPage />} />
        <Route path="invitations/:id/accept" element={<InvitationAcceptPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="overview" element={<OverviewPage />} />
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
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/new" element={<InvoiceBuilderPage />} />
          <Route path="invoices/:id" element={<InvoiceDetailPage />} />
          <Route path="payments" element={<PaymentsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

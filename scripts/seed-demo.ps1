<#
  Seeds realistic demo data into Demo Company via the live BizFlow API.
  Logs in as owner@bizflow.local (created earlier) and populates tax rules,
  catalog items, leads, customers (with contacts & notes), quotations,
  invoices, and a credit note so every screen & dashboard chart has rich data.

  Usage: .\scripts\seed-demo.ps1
#>
param(
  [string]$ApiUrl = 'http://localhost:3000/api/v1',
  [string]$Email = 'owner@bizflow.local',
  [string]$Password = 'BizFlow123!'
)
$ErrorActionPreference = 'Stop'

function Post($path, $body, $token, $orgId) {
  $h = @{}
  if ($token) { $h.Authorization = "Bearer $token" }
  if ($orgId) { $h['X-Organization-Id'] = $orgId }
  Invoke-RestMethod -Method Post -Uri "$ApiUrl$path" -Headers $h -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 6)
}

function GetApi($path, $token, $orgId) {
  $h = @{ Authorization = "Bearer $token" }
  if ($orgId) { $h['X-Organization-Id'] = $orgId }
  Invoke-RestMethod -Method Get -Uri "$ApiUrl$path" -Headers $h
}

$auth = Post '/auth/login' @{ email = $Email; password = $Password } $null $null
$token = $auth.accessToken
$orgs = GetApi '/organizations' $token $null
$org = $orgs | Select-Object -First 1
if (-not $org) { throw "No organization found for $Email" }
$orgId = $org.id
Write-Host "Seeding into '$($org.name)' ($orgId)..." -ForegroundColor Cyan

# 1. Tax Rules
$taxSales = Post '/sales/tax-rules' @{ name = 'Sales Tax'; rateBasisPoints = 825; isInclusive = $false } $token $orgId
$taxVat   = Post '/sales/tax-rules' @{ name = 'Standard VAT'; rateBasisPoints = 2000; isInclusive = $true } $token $orgId
$taxRed   = Post '/sales/tax-rules' @{ name = 'Reduced Rate'; rateBasisPoints = 500; isInclusive = $false } $token $orgId

# 2. Catalog Items
$cAudit = Post '/sales/catalog-items' @{ name = 'Design System Architecture'; description = 'Full UI audit & token system'; type = 'service'; priceAmount = 480000; currencyCode = 'USD'; sku = 'SRV-DSA'; taxRuleId = $taxSales.id } $token $orgId
$cEng   = Post '/sales/catalog-items' @{ name = 'Frontend Engineering Hour'; description = 'Senior React/TS implementation'; type = 'service'; priceAmount = 18500; currencyCode = 'USD'; sku = 'SRV-ENG'; taxRuleId = $taxSales.id } $token $orgId
$cDisc  = Post '/sales/catalog-items' @{ name = 'Technical Discovery Sprint'; description = '2-week architecture & roadmap'; type = 'service'; priceAmount = 320000; currencyCode = 'USD'; sku = 'SRV-DSC'; taxRuleId = $taxRed.id } $token $orgId
$cRet   = Post '/sales/catalog-items' @{ name = 'Quarterly Advisory Retainer'; description = 'Executive product & tech advisory'; type = 'service'; priceAmount = 125000; currencyCode = 'USD'; sku = 'SRV-ADV' } $token $orgId
$cOnb   = Post '/sales/catalog-items' @{ name = 'Cloud Onboarding Package'; description = 'Production deployment & security setup'; type = 'product'; priceAmount = 240000; currencyCode = 'USD'; sku = 'PRD-CLD'; taxRuleId = $taxVat.id } $token $orgId

# 3. Leads -> Convert 5 to Customers, keep 3 open
$customerSpecs = @(
  @{ fullName = 'Clara Bennett'; companyName = 'Northwind Architecture Studio'; email = 'billing@northwind.studio'; phone = '+1 415 555 0142'; source = 'referral'; contact = 'Marcus Cole'; contactEmail = 'marcus@northwind.studio'; note = 'Signed Q1 design system retainer; prefers Net 14 invoicing.' },
  @{ fullName = 'David Morales'; companyName = 'Helios Energy Labs'; email = 'finance@helioslabs.io'; phone = '+1 512 555 0198'; source = 'website'; contact = 'Priya Patel'; contactEmail = 'priya@helioslabs.io'; note = 'Requested quarterly advisory plus engineering support for dashboard launch.' },
  @{ fullName = 'Hannah Richter'; companyName = 'Vanguard Legal Group'; email = 'ap@vanguardlegal.com'; phone = '+1 212 555 0174'; source = 'partner'; contact = 'Owen Brooks'; contactEmail = 'owen@vanguardlegal.com'; note = 'Requires PDF invoices with itemized tax breakdown.' },
  @{ fullName = 'Liam OConnor'; companyName = 'Kestrel Product Co.'; email = 'accounts@kestrel.co'; phone = '+1 206 555 0115'; source = 'referral'; contact = 'Sofia Chen'; contactEmail = 'sofia@kestrel.co'; note = 'Fast-growing B2B SaaS team; interested in multi-quarter engagement.' },
  @{ fullName = 'Nadia Al-Mansoor'; companyName = 'Meridian Logistics'; email = 'invoices@meridianlog.com'; phone = '+1 312 555 0163'; source = 'outbound'; contact = 'Ethan Park'; contactEmail = 'ethan@meridianlog.com'; note = 'Migrating internal operations portal; kickoff scheduled next month.' }
)

$customers = @()
foreach ($s in $customerSpecs) {
  $lead = Post '/crm/leads' @{ fullName = $s.fullName; companyName = $s.companyName; email = $s.email; phone = $s.phone; source = $s.source } $token $orgId
  $cust = Post "/crm/leads/$($lead.id)/convert" @{} $token $orgId
  Post "/crm/customers/$($cust.id)/contacts" @{ fullName = $s.contact; email = $s.contactEmail } $token $orgId | Out-Null
  Post "/crm/customers/$($cust.id)/notes" @{ body = $s.note } $token $orgId | Out-Null
  $customers += $cust
}

# 3 Open Leads
Post '/crm/leads' @{ fullName = 'Julian Mercer'; companyName = 'Cobalt Ventures'; email = 'julian@cobaltvc.com'; phone = '+1 650 555 0181'; source = 'referral' } $token $orgId | Out-Null
Post '/crm/leads' @{ fullName = 'Tessa Lindqvist'; companyName = 'Atlas Robotics'; email = 'tessa@atlasrobotics.ai'; phone = '+1 617 555 0139'; source = 'website' } $token $orgId | Out-Null
Post '/crm/leads' @{ fullName = 'Mateo Silva'; companyName = 'Solstice Media'; email = 'mateo@solsticemedia.co'; source = 'inbound' } $token $orgId | Out-Null

# 4. Quotations across lifecycle states
$future30 = (Get-Date).AddDays(30).ToString('yyyy-MM-dd')
$future14 = (Get-Date).AddDays(14).ToString('yyyy-MM-dd')
$future45 = (Get-Date).AddDays(45).ToString('yyyy-MM-dd')
$past10   = (Get-Date).AddDays(-10).ToString('yyyy-MM-dd')

# Q1: Accepted & converted to Invoice
$q1 = Post '/sales/quotations' @{ customerId = $customers[0].id; currencyCode = 'USD'; validUntil = $future30; notes = 'Phase 1 design system + 24h implementation.'; items = @(@{ catalogItemId = $cAudit.id; quantity = 1 }, @{ catalogItemId = $cEng.id; quantity = 24 }) } $token $orgId
Post "/sales/quotations/$($q1.id)/send" @{} $token $orgId | Out-Null
Post "/sales/quotations/$($q1.id)/accept" @{} $token $orgId | Out-Null

# Q2: Accepted (kept ready to convert on dashboard!)
$q2 = Post '/sales/quotations' @{ customerId = $customers[1].id; currencyCode = 'USD'; validUntil = $future30; notes = 'Q1 discovery sprint + advisory retainer.'; items = @(@{ catalogItemId = $cDisc.id; quantity = 1 }, @{ catalogItemId = $cRet.id; quantity = 2 }) } $token $orgId
Post "/sales/quotations/$($q2.id)/send" @{} $token $orgId | Out-Null
Post "/sales/quotations/$($q2.id)/accept" @{} $token $orgId | Out-Null

# Q3: Sent (awaiting client reply)
$q3 = Post '/sales/quotations' @{ customerId = $customers[2].id; currencyCode = 'USD'; validUntil = $future45; notes = 'Cloud onboarding + 16h engineering.'; items = @(@{ catalogItemId = $cOnb.id; quantity = 1 }, @{ catalogItemId = $cEng.id; quantity = 16 }) } $token $orgId
Post "/sales/quotations/$($q3.id)/send" @{} $token $orgId | Out-Null

# Q4: Draft
$q4 = Post '/sales/quotations' @{ customerId = $customers[3].id; currencyCode = 'USD'; validUntil = $future30; notes = 'Draft scope for Q2 product redesign.'; items = @(@{ catalogItemId = $cAudit.id; quantity = 1 }, @{ catalogItemId = $cRet.id; quantity = 1 }) } $token $orgId

# Q5: Rejected
$q5 = Post '/sales/quotations' @{ customerId = $customers[4].id; currencyCode = 'USD'; validUntil = $future14; notes = 'Initial legacy migration proposal.'; items = @(@{ catalogItemId = $cDisc.id; quantity = 2 }) } $token $orgId
Post "/sales/quotations/$($q5.id)/send" @{} $token $orgId | Out-Null
Post "/sales/quotations/$($q5.id)/reject" @{} $token $orgId | Out-Null

# Q6: Expired
$q6 = Post '/sales/quotations' @{ customerId = $customers[0].id; currencyCode = 'USD'; validUntil = $past10; notes = 'Optional Q4 workshop add-on.'; items = @(@{ catalogItemId = $cRet.id; quantity = 1 }) } $token $orgId
Post "/sales/quotations/$($q6.id)/send" @{} $token $orgId | Out-Null
Post "/sales/quotations/$($q6.id)/expire" @{} $token $orgId | Out-Null

# 5. Invoices across lifecycle states
# INV-1: Converted from Q1 and Sent + 1 Credit Note issued
$inv1 = Post "/invoicing/invoices/from-quotation/$($q1.id)" @{} $token $orgId
Post "/invoicing/invoices/$($inv1.id)/send" @{} $token $orgId | Out-Null
Post "/invoicing/invoices/$($inv1.id)/credit-notes" @{ amount = 50000; reason = 'Early-payment partner courtesy credit' } $token $orgId | Out-Null

# INV-2: Sent (upcoming due date)
$inv2 = Post '/invoicing/invoices' @{ customerId = $customers[1].id; currencyCode = 'USD'; dueDate = $future14; notes = 'Monthly engineering retainer — December.'; items = @(@{ catalogItemId = $cEng.id; quantity = 32 }, @{ catalogItemId = $cRet.id; quantity = 1 }) } $token $orgId
Post "/invoicing/invoices/$($inv2.id)/send" @{} $token $orgId | Out-Null

# INV-3: Sent with past due date (the 20s overdue scheduler will mark this overdue!)
$inv3 = Post '/invoicing/invoices' @{ customerId = $customers[2].id; currencyCode = 'USD'; dueDate = $past10; notes = 'Discovery sprint milestone — Net 14.'; items = @(@{ catalogItemId = $cDisc.id; quantity = 1 }) } $token $orgId
Post "/invoicing/invoices/$($inv3.id)/send" @{} $token $orgId | Out-Null

# INV-4: Sent (larger enterprise onboarding)
$inv4 = Post '/invoicing/invoices' @{ customerId = $customers[3].id; currencyCode = 'USD'; dueDate = $future30; notes = 'Cloud onboarding package + implementation.'; items = @(@{ catalogItemId = $cOnb.id; quantity = 2 }, @{ catalogItemId = $cEng.id; quantity = 20 }) } $token $orgId
Post "/invoicing/invoices/$($inv4.id)/send" @{} $token $orgId | Out-Null

# INV-5: Draft (ready to send)
Post '/invoicing/invoices' @{ customerId = $customers[4].id; currencyCode = 'USD'; dueDate = $future45; notes = 'Draft invoice for January kickoff.'; items = @(@{ catalogItemId = $cAudit.id; quantity = 1 }) } $token $orgId | Out-Null

# INV-6: Voided
$inv6 = Post '/invoicing/invoices' @{ customerId = $customers[0].id; currencyCode = 'USD'; dueDate = $future14; notes = 'Duplicate draft — voided.'; items = @(@{ catalogItemId = $cRet.id; quantity = 1 }) } $token $orgId
Post "/invoicing/invoices/$($inv6.id)/void" @{} $token $orgId | Out-Null

Write-Host "Seed complete! Created:" -ForegroundColor Green
Write-Host "  - 3 tax rules"
Write-Host "  - 5 catalog items"
Write-Host "  - 8 leads (5 converted to customers with contacts & notes, 3 open)"
Write-Host "  - 6 quotations (draft, sent, accepted, rejected, expired)"
Write-Host "  - 6 invoices (draft, sent, past-due/overdue, void) + 1 credit note"

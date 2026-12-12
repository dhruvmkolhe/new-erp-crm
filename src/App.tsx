import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { LicenseProvider } from './contexts/LicenseContext';
import { SettingsProvider } from './contexts/SettingsContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import { Toaster } from './components/ui/sonner';
import { Skeleton } from './components/ui/skeleton';

// Login is the unauthenticated first paint — keep it in the entry chunk.
// Every authenticated page (Recharts, Zod schemas, dialogs) loads on demand.
import Login from './pages/Login';

const ActivateLicense = lazy(() => import('./pages/ActivateLicense'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const NotFound = lazy(() => import('./pages/NotFound'));
const Products = lazy(() => import('./pages/inventory/Products'));
const Warehouses = lazy(() => import('./pages/inventory/Warehouses'));
const Stock = lazy(() => import('./pages/inventory/Stock'));
const Customers = lazy(() => import('./pages/sales/Customers'));
const Leads = lazy(() => import('./pages/sales/Leads'));
const Quotations = lazy(() => import('./pages/sales/Quotations'));
const Orders = lazy(() => import('./pages/sales/Orders'));
const Invoices = lazy(() => import('./pages/sales/Invoices'));
const Vendors = lazy(() => import('./pages/purchase/Vendors'));
const PurchaseOrders = lazy(() => import('./pages/purchase/PurchaseOrders'));
const Receipts = lazy(() => import('./pages/purchase/Receipts'));
const Bills = lazy(() => import('./pages/purchase/Bills'));
const ChartOfAccounts = lazy(() => import('./pages/accounting/ChartOfAccounts'));
const Journals = lazy(() => import('./pages/accounting/Journals'));
const Financials = lazy(() => import('./pages/accounting/Financials'));
const Employees = lazy(() => import('./pages/hr/Employees'));
const Attendance = lazy(() => import('./pages/hr/Attendance'));
const Leave = lazy(() => import('./pages/hr/Leave'));
const Payroll = lazy(() => import('./pages/hr/Payroll'));
const BillsOfMaterials = lazy(() => import('./pages/manufacturing/BillsOfMaterials'));
const WorkOrders = lazy(() => import('./pages/manufacturing/WorkOrders'));
const Reports = lazy(() => import('./pages/Reports'));
const Settings = lazy(() => import('./pages/Settings'));

function PageFallback() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <LicenseProvider>
          <SettingsProvider>
            <BrowserRouter>
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path="/activate" element={<ActivateLicense />} />
                  <Route
                    element={
                      <ProtectedRoute>
                        <AppShell />
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={<Dashboard />} />
                    <Route path="inventory/products" element={<Products />} />
                    <Route path="inventory/warehouses" element={<Warehouses />} />
                    <Route path="inventory/stock" element={<Stock />} />
                    <Route path="sales/customers" element={<Customers />} />
                    <Route path="sales/leads" element={<Leads />} />
                    <Route path="sales/quotations" element={<Quotations />} />
                    <Route path="sales/orders" element={<Orders />} />
                    <Route path="sales/invoices" element={<Invoices />} />
                    <Route path="purchase/vendors" element={<Vendors />} />
                    <Route path="purchase/orders" element={<PurchaseOrders />} />
                    <Route path="purchase/receipts" element={<Receipts />} />
                    <Route path="purchase/bills" element={<Bills />} />
                    <Route path="accounting/accounts" element={<ChartOfAccounts />} />
                    <Route path="accounting/journals" element={<Journals />} />
                    <Route path="accounting/financials" element={<Financials />} />
                    <Route path="hr/employees" element={<Employees />} />
                    <Route path="hr/attendance" element={<Attendance />} />
                    <Route path="hr/leave" element={<Leave />} />
                    <Route path="hr/payroll" element={<Payroll />} />
                    <Route path="manufacturing/boms" element={<BillsOfMaterials />} />
                    <Route path="manufacturing/work-orders" element={<WorkOrders />} />
                    <Route path="reports" element={<Reports />} />
                    <Route path="settings" element={<Settings />} />
                  </Route>
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
              <Toaster />
            </BrowserRouter>
          </SettingsProvider>
        </LicenseProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

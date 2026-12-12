import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  IndianRupee,
  Package,
  Receipt,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { useApiResource } from '../lib/useResource';
import { useSettings } from '../contexts/SettingsContext';
import { formatCompactCurrency, formatCurrency, formatNumber, fiscalYearLabel, relativeTime } from '../lib/utils';

type DashboardData = {
  kpis: {
    revenue_month: number;
    revenue_prev: number;
    revenue_trend: number;
    expense_month: number;
    gross_profit: number;
    gross_margin: number;
    receivables: number;
    payables: number;
    inventory_value: number;
    open_orders: number;
    open_order_value: number;
    low_stock_count: number;
    headcount: number;
    payroll_cost: number;
    customer_count: number;
    product_count: number;
  };
  trend: { month: string; revenue: number; expense: number }[];
  low_stock: { id: number; sku: string; name: string; on_hand: number; reorder_level: number; shortage: number }[];
  top_customers: { id: number; name: string; revenue: number }[];
  activity: {
    id: number;
    module: string;
    entity: string;
    action: string;
    user_email: string;
    created_at: string;
  }[];
};

type Granularity = 'yearly' | 'monthly' | 'weekly' | 'daily';

const GRANULARITY_SUBTITLES: Record<Granularity, (range: '8' | '12') => string> = {
  yearly: () => 'Yearly performance across the last 5 years',
  monthly: (range) => `Monthly performance across the last ${range} periods`,
  weekly: (range) => `Weekly performance across the last ${range} weeks`,
  daily: (range) => `Day-by-day performance across the last ${range === '12' ? '30' : '10'} days`,
};

export default function Dashboard() {
  const [range, setRange] = useState<'8' | '12'>('8');
  const [granularity, setGranularity] = useState<Granularity>('daily');
  const { data, loading, error } = useApiResource<DashboardData>('/api/system', {
    resource: 'dashboard',
    months: range,
    granularity,
  });
  const { settings } = useSettings();
  const currency = settings?.currency ?? 'USD';

  const trend = useMemo(() => data?.trend ?? [], [data]);

  const kpis = data?.kpis;
  const rangeButtonLabel =
    granularity === 'daily'
      ? `Last ${range === '12' ? '30' : '10'} days`
      : granularity === 'weekly'
        ? `Last ${range} weeks`
        : granularity === 'yearly'
          ? 'Last 5 years'
          : `Last ${range} months`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations dashboard"
        description={`Live consolidated view across ${settings?.company_name ?? 'your organisation'} — revenue, inventory, cash and pipeline in one place.`}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="muted">{fiscalYearLabel(settings?.fiscal_year_start)}</Badge>
            <Badge variant="muted">GST · INR</Badge>
            <Button
              variant="outline"
              size="sm"
              disabled={granularity === 'yearly'}
              onClick={() => setRange(range === '8' ? '12' : '8')}
            >
              {rangeButtonLabel}
            </Button>
            <Button asChild size="sm">
              <Link to="/reports">
                Export reports <ArrowRight />
              </Link>
            </Button>
          </div>
        }
      />

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Revenue (MTD)"
          value={loading ? '' : formatCurrency(kpis?.revenue_month, currency)}
          icon={<IndianRupee />}
          trend={kpis?.revenue_trend}
          trendLabel="vs previous month"
          loading={loading}
        />
        <StatCard
          label="Gross profit"
          value={loading ? '' : formatCurrency(kpis?.gross_profit, currency)}
          icon={<TrendingUp />}
          hint={kpis ? `${formatNumber(kpis.gross_margin, 1)}% margin` : undefined}
          loading={loading}
        />
        <StatCard
          label="Receivables"
          value={loading ? '' : formatCurrency(kpis?.receivables, currency)}
          icon={<Receipt />}
          hint="Outstanding customer invoices"
          loading={loading}
        />
        <StatCard
          label="Inventory value"
          value={loading ? '' : formatCurrency(kpis?.inventory_value, currency)}
          icon={<Boxes />}
          hint={`${formatNumber(kpis?.product_count ?? 0)} SKUs on file`}
          loading={loading}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Payables"
          value={loading ? '' : formatCurrency(kpis?.payables, currency)}
          icon={<Wallet />}
          hint="Open vendor bills"
          loading={loading}
        />
        <StatCard
          label="Open orders"
          value={loading ? '' : formatNumber(kpis?.open_orders)}
          icon={<ShoppingCart />}
          hint={loading ? undefined : `Value ${formatCurrency(kpis?.open_order_value, currency)}`}
          loading={loading}
        />
        <StatCard
          label="Low stock alerts"
          value={loading ? '' : formatNumber(kpis?.low_stock_count)}
          icon={<AlertTriangle />}
          hint="SKUs below reorder level"
          loading={loading}
        />
        <StatCard
          label="Headcount"
          value={loading ? '' : formatNumber(kpis?.headcount)}
          icon={<Users />}
          hint={loading ? undefined : `Payroll ${formatCurrency(kpis?.payroll_cost, currency)}`}
          loading={loading}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle>Revenue vs expenses</CardTitle>
              <p className="text-sm text-muted-foreground">{GRANULARITY_SUBTITLES[granularity](range)}</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="muted">{currency}</Badge>
              <Select value={granularity} onValueChange={(v) => setGranularity(v as Granularity)}>
                <SelectTrigger className="h-8 w-[130px] text-xs" aria-label="Chart granularity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="yearly">Yearly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="daily">Day by day</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart
                  data={trend}
                  barGap={4}
                  barCategoryGap="24%"
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={78}
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--muted)', opacity: 0.35 }}
                    contentStyle={{
                      background: 'var(--popover)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      color: 'var(--popover-foreground)',
                      fontSize: 12,
                    }}
                    labelStyle={{ color: 'var(--popover-foreground)', fontWeight: 500 }}
                    itemStyle={{ color: 'var(--popover-foreground)' }}
                    separator=" · "
                    formatter={(value: number, name: string) => [formatCurrency(value, currency), name]}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 12 }}
                    payload={[
                      { value: 'Revenue', type: 'rect', color: 'var(--chart-1)' },
                      { value: 'Expenses', type: 'rect', color: 'var(--chart-3)' },
                    ]}
                  />
                  <Bar
                    dataKey="revenue"
                    name="Revenue"
                    fill="var(--chart-1)"
                    fillOpacity={0.92}
                    maxBarSize={28}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="expense"
                    name="Expenses"
                    fill="var(--chart-3)"
                    fillOpacity={0.85}
                    maxBarSize={28}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Customer concentration</CardTitle>
            <p className="text-sm text-muted-foreground">Top accounts by billed revenue</p>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie
                    data={data?.top_customers ?? []}
                    dataKey="revenue"
                    nameKey="name"
                    innerRadius={58}
                    outerRadius={92}
                    paddingAngle={3}
                    stroke="var(--card)"
                  >
                    {(data?.top_customers ?? []).map((_, index) => (
                      <Cell
                        key={index}
                        fill={`var(--chart-${(index % 5) + 1})`}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: 'var(--popover)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      color: 'var(--popover-foreground)',
                      fontSize: 12,
                    }}
                    labelStyle={{ color: 'var(--popover-foreground)', fontWeight: 500 }}
                    itemStyle={{ color: 'var(--popover-foreground)' }}
                    separator=" · "
                    formatter={(value: number, name: string) => [formatCurrency(value, currency), name]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Low stock alerts</CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link to="/inventory/stock">View stock</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)
            ) : (data?.low_stock ?? []).length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                All SKUs are above their reorder level.
              </p>
            ) : (
              (data?.low_stock ?? []).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <p className="text-xs text-muted-foreground">{item.sku}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular text-sm">
                      {formatNumber(item.on_hand)} / {formatNumber(item.reorder_level)}
                    </span>
                    <Badge variant="warning">short {formatNumber(item.shortage)}</Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <p className="text-sm text-muted-foreground">Audit trail of every change made in this workspace</p>
          </CardHeader>
          <CardContent className="space-y-2">
            {loading ? (
              Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)
            ) : (
              (data?.activity ?? []).map((entry) => (
                <div key={entry.id} className="flex items-start gap-3 rounded-md border px-3 py-2">
                  <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Package className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">
                      <span className="font-medium">{entry.action.replace(/_/g, ' ').toLowerCase()}</span>{' '}
                      <span className="text-muted-foreground">{entry.entity.replace(/_/g, ' ')}</span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {entry.user_email} · {relativeTime(entry.created_at)}
                    </p>
                  </div>
                  <Badge variant="muted" className="shrink-0 capitalize">
                    {entry.module}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

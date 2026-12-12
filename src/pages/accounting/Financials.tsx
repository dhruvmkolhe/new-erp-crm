import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileSpreadsheet, PieChart as PieIcon, Printer, Scale } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Table, TableBody, TableCell, TableFoot, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Skeleton } from '../../components/ui/skeleton';
import { useApiResource } from '../../lib/useResource';
import { useSettings } from '../../contexts/SettingsContext';
import { downloadCSV, downloadSpreadsheet, formatCompactCurrency, formatCurrency } from '../../lib/utils';

type Financials = {
  profit_loss: {
    income: { code: string; name: string; balance: number }[];
    expense: { code: string; name: string; balance: number }[];
    total_income: number;
    total_expense: number;
    net_profit: number;
  };
  balance_sheet: {
    assets: { code: string; name: string; balance: number }[];
    liabilities: { code: string; name: string; balance: number }[];
    equity: { code: string; name: string; balance: number }[];
    total_assets: number;
    total_liabilities: number;
    total_equity: number;
    balanced: boolean;
  };
  trial_balance: { code: string; name: string; type: string; debit: number; credit: number; balance: number }[];
};

export default function Financials() {
  const { data, loading } = useApiResource<Financials>('/api/accounting', { resource: 'financials' });
  const { settings } = useSettings();
  const currency = settings?.currency ?? 'USD';

  const chartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Income', value: data.profit_loss.total_income },
      { name: 'Expenses', value: data.profit_loss.total_expense },
      { name: 'Net profit', value: data.profit_loss.net_profit },
    ];
  }, [data]);

  const exportRows = useMemo(() => {
    if (!data) return [];
    const rows = [
      ...data.profit_loss.income.map((a) => ({ statement: 'Profit & Loss', account: `${a.code} ${a.name}`, amount: a.balance })),
      ...data.profit_loss.expense.map((a) => ({ statement: 'Profit & Loss', account: `${a.code} ${a.name}`, amount: a.balance })),
      { statement: 'Profit & Loss', account: 'Net profit', amount: data.profit_loss.net_profit },
      ...data.balance_sheet.assets.map((a) => ({ statement: 'Balance Sheet', account: `${a.code} ${a.name}`, amount: a.balance })),
      ...data.balance_sheet.liabilities.map((a) => ({ statement: 'Balance Sheet', account: `${a.code} ${a.name}`, amount: a.balance })),
      ...data.balance_sheet.equity.map((a) => ({ statement: 'Balance Sheet', account: `${a.code} ${a.name}`, amount: a.balance })),
    ];
    return rows;
  }, [data]);

  const exportCsv = () => {
    downloadCSV(`vertex-financials-${new Date().toISOString().slice(0, 10)}`, exportRows);
  };
  const exportExcel = () => {
    downloadSpreadsheet(`vertex-financials-${new Date().toISOString().slice(0, 10)}`, exportRows, 'Financial statements');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial statements"
        description="Auto-generated profit & loss and balance sheet derived from posted double-entry journals."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel}>
              <FileSpreadsheet /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer /> Print / PDF
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total income</p>
            {loading ? <Skeleton className="mt-2 h-7 w-32" /> : <p className="mt-1 text-2xl font-semibold tabular">{formatCurrency(data?.profit_loss.total_income, currency)}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total expenses</p>
            {loading ? <Skeleton className="mt-2 h-7 w-32" /> : <p className="mt-1 text-2xl font-semibold tabular">{formatCurrency(data?.profit_loss.total_expense, currency)}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Net profit</p>
            {loading ? (
              <Skeleton className="mt-2 h-7 w-32" />
            ) : (
              <p
                className={`mt-1 text-2xl font-semibold tabular ${
                  (data?.profit_loss.net_profit ?? 0) >= 0 ? 'text-success' : 'text-destructive'
                }`}
              >
                {formatCurrency(data?.profit_loss.net_profit, currency)}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card className="print-page">
          <CardHeader>
            <CardTitle>Profit &amp; loss statement</CardTitle>
            <p className="text-sm text-muted-foreground">Period to date · all posted journals</p>
          </CardHeader>
          <CardContent className="space-y-6">
            {loading ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Income</p>
                  <Table>
                    <TableBody>
                      {data?.profit_loss.income.map((a) => (
                        <TableRow key={a.code}>
                          <TableCell className="text-sm">
                            <span className="font-mono text-xs text-muted-foreground">{a.code}</span> {a.name}
                          </TableCell>
                          <TableCell className="text-right tabular">{formatCurrency(a.balance, currency)}</TableCell>
                        </TableRow>
                      ))}
                      {data?.profit_loss.income.length === 0 && (
                        <TableRow>
                          <TableCell className="text-sm text-muted-foreground">No income posted yet</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                    <TableFoot>
                      <TableRow>
                        <TableCell className="font-semibold">Total income</TableCell>
                        <TableCell className="text-right font-semibold tabular">
                          {formatCurrency(data?.profit_loss.total_income, currency)}
                        </TableCell>
                      </TableRow>
                    </TableFoot>
                  </Table>
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Expenses</p>
                  <Table>
                    <TableBody>
                      {data?.profit_loss.expense.map((a) => (
                        <TableRow key={a.code}>
                          <TableCell className="text-sm">
                            <span className="font-mono text-xs text-muted-foreground">{a.code}</span> {a.name}
                          </TableCell>
                          <TableCell className="text-right tabular">{formatCurrency(a.balance, currency)}</TableCell>
                        </TableRow>
                      ))}
                      {data?.profit_loss.expense.length === 0 && (
                        <TableRow>
                          <TableCell className="text-sm text-muted-foreground">No expenses posted yet</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                    <TableFoot>
                      <TableRow>
                        <TableCell className="font-semibold">Total expenses</TableCell>
                        <TableCell className="text-right font-semibold tabular">
                          {formatCurrency(data?.profit_loss.total_expense, currency)}
                        </TableCell>
                      </TableRow>
                    </TableFoot>
                  </Table>
                </div>
                <Table>
                  <TableFoot>
                    <TableRow className="border-t-2">
                      <TableCell className="font-semibold">Net profit</TableCell>
                      <TableCell className="text-right text-base font-semibold tabular">
                        {formatCurrency(data?.profit_loss.net_profit, currency)}
                      </TableCell>
                    </TableRow>
                  </TableFoot>
                </Table>
              </>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="print-page">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Balance sheet</CardTitle>
                <p className="text-sm text-muted-foreground">As at today</p>
              </div>
              {data && (
                <Badge variant={data.balance_sheet.balanced ? 'success' : 'destructive'}>
                  <Scale className="mr-1 h-3 w-3" />
                  {data.balance_sheet.balanced ? 'Balanced' : 'Out of balance'}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {loading ? (
                <Skeleton className="h-56 w-full" />
              ) : (
                <>
                  {[
                    { label: 'Assets', rows: data?.balance_sheet.assets ?? [], total: data?.balance_sheet.total_assets },
                    { label: 'Liabilities', rows: data?.balance_sheet.liabilities ?? [], total: data?.balance_sheet.total_liabilities },
                    { label: 'Equity', rows: data?.balance_sheet.equity ?? [], total: data?.balance_sheet.total_equity },
                  ].map((group) => (
                    <div key={group.label}>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {group.label}
                      </p>
                      <Table>
                        <TableBody>
                          {group.rows.map((a) => (
                            <TableRow key={a.code}>
                              <TableCell className="text-sm">
                                <span className="font-mono text-xs text-muted-foreground">{a.code}</span> {a.name}
                              </TableCell>
                              <TableCell className="text-right tabular">{formatCurrency(a.balance, currency)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                        <TableFoot>
                          <TableRow>
                            <TableCell className="font-semibold">Total {group.label.toLowerCase()}</TableCell>
                            <TableCell className="text-right font-semibold tabular">
                              {formatCurrency(group.total, currency)}
                            </TableCell>
                          </TableRow>
                        </TableFoot>
                      </Table>
                    </div>
                  ))}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PieIcon className="h-4 w-4" /> Income vs expenses
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <Skeleton className="h-56 w-full" />
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={74}
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                      tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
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
                      formatter={(value: number) => [formatCurrency(value, currency), 'Amount']}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="value" name="Amount" radius={[4, 4, 0, 0]} maxBarSize={64}>
                      {chartData.map((entry, index) => (
                        <Cell key={entry.name} fill={`var(--chart-${(index % 5) + 1})`} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="print-page">
        <CardHeader>
          <CardTitle>Trial balance</CardTitle>
          <p className="text-sm text-muted-foreground">Every posted debit (Dr) and credit (Cr) by account</p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Debit (Dr)</TableHead>
                  <TableHead className="text-right">Credit (Cr)</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.trial_balance ?? []).map((row) => (
                  <TableRow key={row.code}>
                    <TableCell className="font-mono text-xs">{row.code}</TableCell>
                    <TableCell>{row.name}</TableCell>
                    <TableCell className="capitalize text-muted-foreground">{row.type}</TableCell>
                    <TableCell className="text-right tabular">{formatCurrency(row.debit, currency)}</TableCell>
                    <TableCell className="text-right tabular">{formatCurrency(row.credit, currency)}</TableCell>
                    <TableCell className="text-right tabular font-medium">{formatCurrency(row.balance, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

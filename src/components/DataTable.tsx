import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Skeleton } from './ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { cn } from '../lib/utils';

export type DataTableColumn<T> = {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  value?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  className?: string;
  headerClassName?: string;
  sortable?: boolean;
};

export type DataTableFilter = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
};

type DataTableProps<T extends Record<string, unknown>> = {
  columns: DataTableColumn<T>[];
  data: T[];
  loading?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  searchKeys?: string[];
  filters?: DataTableFilter[];
  pageSize?: number;
  onRowClick?: (row: T) => void;
  toolbar?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  rowKey?: (row: T) => string | number;
  className?: string;
  footer?: ReactNode;
};

function normalize(value: unknown) {
  if (value === null || value === undefined) return '';
  return String(value).toLowerCase();
}

export function DataTable<T extends Record<string, unknown>>({
  columns,
  data,
  loading = false,
  searchable = true,
  searchPlaceholder = 'Search…',
  searchKeys,
  filters = [],
  pageSize: initialPageSize = 10,
  onRowClick,
  toolbar,
  emptyTitle = 'No records found',
  emptyDescription = 'Adjust your filters or create a new record.',
  rowKey,
  className,
  footer,
}: DataTableProps<T>) {
  const [term, setTerm] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});

  const cellValue = (row: T, col: DataTableColumn<T>) =>
    col.value ? col.value(row) : ((row as Record<string, unknown>)[col.key] as string | number | null);

  // Typing must not block on filtering thousands of rows: filter on the
  // deferred term while the input itself stays responsive.
  const deferredTerm = useDeferredValue(term);

  // Parents recreate `columns` every render, so key lookups must be O(1)
  // maps/hash sets built once per change — not Array.find per row per key.
  const columnByKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
  const searchKeyList = useMemo(
    () => (searchKeys?.length ? searchKeys : columns.map((c) => c.key)),
    [searchKeys, columns],
  );

  const filtered = useMemo(() => {
    let rows = data;
    const t = deferredTerm.trim().toLowerCase();
    if (t) {
      const cols = searchKeyList.map((k) => columnByKey.get(k));
      rows = rows.filter((row) =>
        cols.some((col, i) => {
          const value = col ? cellValue(row, col) : (row as Record<string, unknown>)[searchKeyList[i]];
          return normalize(value).includes(t);
        }),
      );
    }
    for (const [key, value] of Object.entries(filterValues)) {
      if (!value || value === 'all') continue;
      const col = columnByKey.get(key);
      rows = rows.filter((row) => {
        const raw = col ? cellValue(row, col) : (row as Record<string, unknown>)[key];
        return String(raw ?? '') === value;
      });
    }
    return rows;
  }, [data, deferredTerm, searchKeyList, columnByKey, filterValues]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const col = columnByKey.get(sort.key);
    if (!col) return filtered;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = cellValue(a, col);
      const bv = cellValue(b, col);
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [filtered, sort, columnByKey]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const toggleSort = (key: string) => {
    setPage(1);
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  };

  const getRowId = (row: T, index: number) => (rowKey ? rowKey(row) : index);

  return (
    <div className={cn('space-y-3', className)}>
      {(searchable || filters.length > 0 || toolbar) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            {searchable && (
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={term}
                  onChange={(e) => {
                    setTerm(e.target.value);
                    setPage(1);
                  }}
                  placeholder={searchPlaceholder}
                  className="pl-8"
                />
              </div>
            )}
            {filters.map((f) => (
              <Select
                key={f.key}
                value={filterValues[f.key] ?? 'all'}
                onValueChange={(v) => {
                  setFilterValues((prev) => ({ ...prev, [f.key]: v }));
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full sm:w-[170px]">
                  <SelectValue placeholder={f.label} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{f.label}: All</SelectItem>
                  {f.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
          </div>
          {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              {columns.map((col) => (
                <TableHead
                  key={col.key}
                  className={cn(
                    col.align === 'right' && 'text-right',
                    col.align === 'center' && 'text-center',
                    col.headerClassName,
                  )}
                >
                  {col.sortable === false ? (
                    col.header
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={cn(
                        'inline-flex items-center gap-1 transition-colors hover:text-foreground',
                        col.align === 'right' && 'flex-row-reverse',
                        sort?.key === col.key && 'text-foreground',
                      )}
                    >
                      {col.header}
                      {sort?.key === col.key ? (
                        sort.dir === 'asc' ? (
                          <ArrowUp className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />
                      )}
                    </button>
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: Math.min(pageSize, 6) }).map((_, i) => (
                <TableRow key={`skeleton-${i}`}>
                  {columns.map((col) => (
                    <TableCell key={col.key}>
                      <Skeleton className="h-4 w-full max-w-[140px]" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : pageRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-40 text-center">
                  <div className="flex flex-col items-center justify-center gap-1">
                    <p className="font-medium">{emptyTitle}</p>
                    <p className="text-sm text-muted-foreground">{emptyDescription}</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row, index) => (
                <TableRow
                  key={getRowId(row, index)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(onRowClick && 'cursor-pointer')}
                >
                  {columns.map((col) => (
                    <TableCell
                      key={col.key}
                      className={cn(
                        col.align === 'right' && 'text-right tabular',
                        col.align === 'center' && 'text-center',
                        col.className,
                      )}
                    >
                      {col.render ? col.render(row) : String(cellValue(row, col) ?? '')}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
        <div className="text-sm text-muted-foreground">
          {loading ? 'Loading…' : `${sorted.length} record${sorted.length === 1 ? '' : 's'}`}
          {!loading && sorted.length > 0 && (
            <span className="ml-1 tabular">
              · page {currentPage} of {totalPages}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(1); }}>
            <SelectTrigger className="h-8 w-[110px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 25, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              aria-label="Next page"
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
      {footer}
    </div>
  );
}

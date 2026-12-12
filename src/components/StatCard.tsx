import type { ReactNode } from 'react';
import { Card, CardContent } from './ui/card';
import { cn } from '../lib/utils';
import { Skeleton } from './ui/skeleton';

export function StatCard({
  label,
  value,
  icon,
  hint,
  trend,
  trendLabel,
  loading = false,
  className,
}: {
  label: string;
  value: string;
  icon?: ReactNode;
  hint?: string;
  trend?: number;
  trendLabel?: string;
  loading?: boolean;
  className?: string;
}) {
  return (
    <Card className={cn('overflow-hidden', className)}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            {loading ? (
              <Skeleton className="h-7 w-28" />
            ) : (
              <p className="break-words text-xl font-semibold leading-tight tabular text-foreground">{value}</p>
            )}
            <div className="flex items-center gap-2">
              {trend !== undefined && !loading && (
                <span
                  className={cn(
                    'inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold tabular',
                    trend >= 0
                      ? 'bg-success/15 text-success'
                      : 'bg-destructive/15 text-destructive',
                  )}
                >
                  {trend >= 0 ? '+' : ''}
                  {trend.toFixed(1)}%
                </span>
              )}
              {(hint || trendLabel) && (
                <p className="truncate text-xs text-muted-foreground">{hint ?? trendLabel}</p>
              )}
            </div>
          </div>
          {icon && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:h-5 [&_svg]:w-5">
              {icon}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

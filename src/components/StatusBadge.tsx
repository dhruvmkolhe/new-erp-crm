import { Badge } from './ui/badge';

const STATUS_STYLES: Record<string, { variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info' | 'muted' | 'outline'; label?: string }> = {
  active: { variant: 'success' },
  paid: { variant: 'success' },
  posted: { variant: 'success' },
  received: { variant: 'success' },
  closed: { variant: 'muted' },
  completed: { variant: 'success' },
  approved: { variant: 'success' },
  won: { variant: 'success' },
  present: { variant: 'success' },
  confirmed: { variant: 'success' },
  draft: { variant: 'muted' },
  pending: { variant: 'warning' },
  partial: { variant: 'warning' },
  sent: { variant: 'info' },
  ordered: { variant: 'info' },
  invoiced: { variant: 'info' },
  in_progress: { variant: 'info' },
  approved_q: { variant: 'info' },
  proposed: { variant: 'info' },
  negotiation: { variant: 'info' },
  qualified: { variant: 'info' },
  new: { variant: 'info' },
  lost: { variant: 'destructive' },
  overdue: { variant: 'destructive' },
  rejected: { variant: 'destructive' },
  cancelled: { variant: 'destructive' },
  void: { variant: 'destructive' },
  missing: { variant: 'destructive' },
  absent: { variant: 'destructive' },
  on_leave: { variant: 'warning' },
  half_day: { variant: 'warning' },
  late: { variant: 'warning' },
  inactive: { variant: 'muted' },
  open: { variant: 'info' },
};

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  if (!status) return <Badge variant="muted">—</Badge>;
  const key = status.toLowerCase().replace(/\s+/g, '_');
  const style = STATUS_STYLES[key] ?? { variant: 'secondary' as const };
  return (
    <Badge variant={style.variant} className={className}>
      {status.replace(/_/g, ' ')}
    </Badge>
  );
}

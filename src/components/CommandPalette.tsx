import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, CornerDownLeft } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { NAV_GROUPS } from '../lib/nav';
import { can } from '../lib/rbac';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [term, setTerm] = useState('');
  const navigate = useNavigate();
  const { role } = useAuth();

  useEffect(() => {
    if (!open) setTerm('');
  }, [open]);

  const groups = useMemo(() => {
    const t = term.trim().toLowerCase();
    return NAV_GROUPS.map((group) => ({
      label: group.label,
      items: group.items.filter((item) => {
        if (!can(role, item.permission)) return false;
        if (!t) return true;
        return (
          item.label.toLowerCase().includes(t) ||
          item.to.toLowerCase().includes(t) ||
          (item.keywords ?? '').toLowerCase().includes(t)
        );
      }),
    })).filter((g) => g.items.length > 0);
  }, [term, role]);

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl p-0 gap-0">
        <DialogHeader className="sr-only">
          <DialogTitle>Command palette</DialogTitle>
          <DialogDescription>Search for pages and modules</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 border-b px-4">
          <Search className="h-4 w-4 text-muted-foreground" />
          <Input
            autoFocus
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Jump to a module, report or action…"
            className="h-12 border-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <kbd className="hidden rounded border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline">
            ESC
          </kbd>
        </div>
        <div className="max-h-[380px] overflow-y-auto scrollbar-thin p-2">
          {groups.length === 0 && (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">No matching modules found.</p>
          )}
          {groups.map((group) => (
            <div key={group.label} className="mb-2">
              <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {group.label}
              </p>
              {group.items.map((item) => (
                <button
                  key={item.to}
                  onClick={() => go(item.to)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground',
                  )}
                >
                  <item.icon className="h-4 w-4 text-muted-foreground" />
                  <span className="flex-1">{item.label}</span>
                  <Badge variant="muted" className="font-mono text-[10px]">
                    {item.to}
                  </Badge>
                  <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              ))}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

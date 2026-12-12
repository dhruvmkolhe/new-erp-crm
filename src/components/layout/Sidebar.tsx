import { memo } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ChevronDown, Boxes, ShieldCheck, ShieldAlert } from 'lucide-react';
import { NAV_GROUPS } from '../../lib/nav';
import { can } from '../../lib/rbac';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings } from '../../contexts/SettingsContext';
import { useLicense } from '../../contexts/LicenseContext';
import { cn } from '../../lib/utils';
import { useMemo, useState } from 'react';

export const Sidebar = memo(function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { role } = useAuth();
  const { settings } = useSettings();
  const { license } = useLicense();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const manufacturingEnabled = settings?.manufacturing_enabled !== false;

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        group,
        items: group.items.filter(
          (item) => can(role, item.permission) && (group.label !== 'Manufacturing' || manufacturingEnabled),
        ),
      })),
    [role, manufacturingEnabled],
  );

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Boxes className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold tracking-tight">Vertex ERP</p>
          <p className="truncate text-[11px] text-muted-foreground">{settings?.company_name ?? 'Enterprise Suite'}</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto scrollbar-thin px-3 py-3">
        {visibleGroups.map(({ group, items }) => {
          if (items.length === 0) return null;
          const isCollapsed = collapsed[group.label];
          return (
            <div key={group.label} className="mb-1">
              <button
                onClick={() => setCollapsed((prev) => ({ ...prev, [group.label]: !prev[group.label] }))}
                className="flex w-full items-center gap-2 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:text-sidebar-foreground"
              >
                <ChevronDown className={cn('h-3 w-3 transition-transform', isCollapsed && '-rotate-90')} />
                {group.label}
              </button>
              {!isCollapsed && (
                <div className="mt-0.5 space-y-0.5">
                  {items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors',
                          isActive
                            ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                            : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                        )
                      }
                    >
                      <item.icon className="h-4 w-4 shrink-0 opacity-80" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border px-3 py-3">
        <Link
          to="/activate"
          title={
            license?.activated
              ? `${license.license?.company_name} · ${license.license?.seats} seats · expiry never`
              : 'No licence detected — the system is running in read-only mode'
          }
          className={cn(
            'flex items-start gap-2 rounded-md border px-2.5 py-2 text-[11px] transition-colors hover:bg-accent/50',
            license?.activated
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-warning/40 bg-warning/10 text-warning',
          )}
        >
          {license?.activated ? (
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-medium leading-tight">
              {license?.activated ? 'Perpetual license active' : 'Read-only mode'}
            </p>
            {license?.activated ? (
              <>
                <p className="mt-0.5 break-words leading-snug opacity-90">
                  {license.license?.company_name ?? 'Licensed'}
                </p>
                <p className="mt-0.5 opacity-70">
                  {license.license?.seats ?? '—'} seats · expiry never
                </p>
              </>
            ) : (
              <p className="mt-0.5 break-words leading-snug opacity-80">
                License not activated — click to activate
              </p>
            )}
          </div>
        </Link>
      </div>
    </div>
  );
});

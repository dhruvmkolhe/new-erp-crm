import { useCallback, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Menu, Search, ShieldAlert, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { CommandPalette } from '../CommandPalette';
import { Button } from '../ui/button';
import { Link } from 'react-router-dom';
import { useLicense } from '../../contexts/LicenseContext';

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { license, readOnly } = useLicense();
  // Stable identities: Header re-subscribes its ⌘K listener when these change.
  const openMobile = useCallback(() => setMobileOpen(true), []);
  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border lg:block">
        <div className="sticky top-0 h-screen">
          <Sidebar />
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative h-full w-72 max-w-[85vw] border-r bg-sidebar shadow-xl">
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute right-2 top-3 z-10"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
            >
              <X />
            </Button>
            <Sidebar onNavigate={closeMobile} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={openMobile} onSearch={openPalette} />
        {readOnly && (
          <div className="flex flex-wrap items-center gap-2 border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm text-warning">
            <ShieldAlert className="h-4 w-4" />
            <span className="font-medium">Read-only mode</span>
            <span className="opacity-80">
              {license?.status === 'missing'
                ? 'No perpetual license detected — all write operations are blocked.'
                : 'The installed license is invalid or expired — all write operations are blocked.'}
            </span>
            <Link to="/activate" className="ml-auto font-semibold underline underline-offset-4">
              Activate license
            </Link>
          </div>
        )}
        <main className="flex-1 px-4 py-5 md:px-6 md:py-6">
          <div className="mx-auto w-full max-w-[1600px]">
            <Outlet />
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

import { useEffect } from 'react';
import { Menu, Search } from 'lucide-react';
import { Button } from '../ui/button';
import { Breadcrumbs } from './Breadcrumbs';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';
import { useSettings } from '../../contexts/SettingsContext';

export function Header({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const { settings } = useSettings();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onSearch();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onSearch]);

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Open navigation">
        <Menu />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Breadcrumbs />
      </div>
      <button
        onClick={onSearch}
        className="hidden h-9 w-64 items-center gap-2 rounded-md border bg-muted/40 px-3 text-sm text-muted-foreground transition-colors hover:bg-muted md:flex"
      >
        <Search className="h-4 w-4" />
        <span className="flex-1 text-left">Search modules…</span>
        <kbd className="rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium">⌘K</kbd>
      </button>
      <Button variant="outline" size="icon" className="md:hidden" onClick={onSearch} aria-label="Search">
        <Search />
      </Button>
      <div className="hidden items-center gap-2 border-l pl-3 sm:flex">
        <span className="hidden text-xs font-medium text-muted-foreground xl:inline">{settings?.company_name}</span>
      </div>
      <ThemeToggle />
      <UserMenu />
    </header>
  );
}

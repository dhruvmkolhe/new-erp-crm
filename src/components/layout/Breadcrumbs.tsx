import { ChevronRight, Home } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { findNavItem } from '../../lib/nav';

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const segments = pathname.split('/').filter(Boolean);
  const items: { label: string; to: string }[] = [];

  if (segments.length === 0) {
    items.push({ label: 'Dashboard', to: '/' });
  } else {
    items.push({ label: 'Dashboard', to: '/' });
    let acc = '';
    segments.forEach((segment) => {
      acc += `/${segment}`;
      const nav = findNavItem(acc);
      const label = nav?.label ?? segment.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      items.push({ label, to: acc });
    });
  }

  return (
    <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-sm md:flex">
      <Home className="h-3.5 w-3.5 text-muted-foreground" />
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <span key={item.to} className="flex items-center gap-1.5">
            {last ? (
              <span className="font-medium text-foreground">{item.label}</span>
            ) : (
              <Link to={item.to} className="text-muted-foreground transition-colors hover:text-foreground">
                {item.label}
              </Link>
            )}
            {!last && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60" />}
          </span>
        );
      })}
    </nav>
  );
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readableForeground, shiftColor } from '../lib/utils';

export type ThemeMode = 'light' | 'dark' | 'system';

export const ACCENT_PRESETS = [
  { name: 'Signal Blue', value: '#2563eb' },
  { name: 'Slate Indigo', value: '#4f46e5' },
  { name: 'Corporate Teal', value: '#0f766e' },
  { name: 'Forest', value: '#15803d' },
  { name: 'Violet', value: '#7c3aed' },
  { name: 'Amber', value: '#b45309' },
  { name: 'Crimson', value: '#b91c1c' },
  { name: 'Graphite', value: '#475569' },
];

type ThemeContextValue = {
  theme: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  setTheme: (t: ThemeMode) => void;
  accent: string;
  setAccent: (hex: string) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'system',
  resolvedTheme: 'light',
  setTheme: () => {},
  accent: '#2563eb',
  setAccent: () => {},
});

const THEME_KEY = 'vertex.theme';
const ACCENT_KEY = 'vertex.accent';

function applyAccent(accent: string, dark: boolean) {
  const root = document.documentElement;
  const primary = dark ? shiftColor(accent, 18, -6) : accent;
  const foreground = readableForeground(primary);
  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-foreground', foreground);
  root.style.setProperty('--ring', primary);
  root.style.setProperty('--chart-1', primary);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
    return (stored as ThemeMode) || 'system';
  });
  const [accent, setAccentState] = useState<string>(() => {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(ACCENT_KEY) : null;
    return stored || '#2563eb';
  });
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemDark(mq.matches);
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
    applyAccent(accent, resolvedTheme === 'dark');
  }, [resolvedTheme, accent]);

  const setTheme = useCallback((t: ThemeMode) => {
    setThemeState(t);
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      /* ignore */
    }
  }, []);

  const setAccent = useCallback((hex: string) => {
    setAccentState(hex);
    try {
      localStorage.setItem(ACCENT_KEY, hex);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme, accent, setAccent }),
    [theme, resolvedTheme, setTheme, accent, setAccent],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

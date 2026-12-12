import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';

export type LicenseInfo = {
  activated: boolean;
  status: 'active' | 'missing' | 'invalid' | 'expired';
  read_only: boolean;
  license: {
    company_name: string | null;
    seats: number | null;
    expiry: string | null;
    issued_at: string | null;
    installed_at: string | null;
    activated_by: string | null;
    key_preview: string | null;
    perpetual: boolean;
  } | null;
};

type LicenseContextValue = {
  license: LicenseInfo | null;
  loading: boolean;
  readOnly: boolean;
  refresh: () => Promise<void>;
};

const LicenseContext = createContext<LicenseContextValue>({
  license: null,
  loading: true,
  readOnly: false,
  refresh: async () => {},
});

export function LicenseProvider({ children }: { children: ReactNode }) {
  const [license, setLicense] = useState<LicenseInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<LicenseInfo>('/api/license', { auth: false });
      setLicense(data);
    } catch (err) {
      console.error('[license] status fetch failed', err);
      setLicense({ activated: false, status: 'missing', read_only: true, license: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ license, loading, readOnly: license ? license.read_only : true, refresh }),
    [license, loading, refresh],
  );

  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}

export function useLicense() {
  return useContext(LicenseContext);
}

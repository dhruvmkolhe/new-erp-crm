import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';

type Params = Record<string, string | number | boolean | undefined | null>;

const DEFAULT_STALE_MS = 15_000;

/* Module-level cache: survives route unmount/remount (back-navigation),
 * dedupes identical concurrent mounts (incl. StrictMode double effects). */
const cache = new Map<string, { data: unknown; at: number }>();
const inflight = new Map<string, Promise<unknown>>();

function cacheKey(path: string, params?: Params) {
  if (!params) return path;
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join('&');
  return qs ? `${path}?${qs}` : path;
}

export function invalidateResourceCache(prefix?: string) {
  for (const key of cache.keys()) {
    if (!prefix || key.startsWith(prefix)) cache.delete(key);
  }
}

export function useApiResource<T>(
  path: string | null,
  params?: Params,
  opts: { staleMs?: number; enabled?: boolean } = {},
) {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  const enabled = opts.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = path ? cacheKey(path, params) : null;
  // Params object identity changes every render at call sites; the stable
  // cache key fully encodes it, so recover params from the key.
  const keyParams = useMemo<Params>(() => {
    if (!key || !key.includes('?')) return {};
    return Object.fromEntries(
      key.slice(key.indexOf('?') + 1).split('&').map((pair) => {
        const eq = pair.indexOf('=');
        return [pair.slice(0, eq), pair.slice(eq + 1)];
      }),
    );
  }, [key]);
  const mountedRef = useRef(true);
  const seqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (force = false) => {
      if (!path || !enabled) {
        if (mountedRef.current) setLoading(false);
        return;
      }
      const k = key!;
      if (!force) {
        const hit = cache.get(k);
        if (hit && Date.now() - hit.at < staleMs) {
          if (mountedRef.current) {
            setData(hit.data as T);
            setLoading(false);
            setError(null);
          }
          return;
        }
      }
      const seq = ++seqRef.current;
      if (mountedRef.current) {
        setLoading(true);
        setError(null);
      }
      try {
        let promise = force ? undefined : inflight.get(k);
        if (!promise) {
          promise = api<T>(path, { params: keyParams }).then((result) => {
            cache.set(k, { data: result, at: Date.now() });
            return result;
          });
          inflight.set(k, promise);
          // Drop when settled; force-reloads bypass (results may be newer).
          promise.then(
            () => inflight.delete(k),
            () => inflight.delete(k),
          );
        }
        const result = (await promise) as T;
        // Ignore stale resolutions (params changed / newer reload won).
        if (mountedRef.current && seq === seqRef.current) setData(result);
      } catch (err) {
        if (mountedRef.current && seq === seqRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to load data');
        }
      } finally {
        if (mountedRef.current && seq === seqRef.current) setLoading(false);
      }
    },
    [key, keyParams, enabled],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const reload = useCallback(() => load(true), [load]);

  return { data, loading, error, reload, setData };
}

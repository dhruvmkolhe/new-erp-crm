import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(async ({ mode, command }) => {
  const plugins = [react(), tailwindcss()];
  // Source-tag instrumentation (Babel parse+traverse+generate per JSX file and
  // a data-source-loc attribute on every element) is a dev/preview aid only.
  // In production builds it bloats every DOM node and slows the build.
  if (command === 'serve') {
    try {
      // @ts-ignore
      const m = await import('./.vite-source-tags.js');
      plugins.push(m.sourceTags());
    } catch {}
  }

  const env = loadEnv(mode, process.cwd(), ['VITE_', 'NEXT_PUBLIC_', 'PORT']);
  const processEnvDefines: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key === 'PORT') continue;
    processEnvDefines[`process.env.${key}`] = JSON.stringify(value);
  }
  const apiTarget = `http://127.0.0.1:${env.PORT || process.env.PORT || 3001}`;

  return {
    plugins,
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: processEnvDefines,
    build: {
      target: 'es2022',
      reportCompressedSize: false,
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          // Stable vendor chunks: repeat visits reuse cache instead of
          // re-downloading whenever any app page changes.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('recharts') || id.includes('victory-vendor')) return 'vendor-charts';
            if (id.includes('@supabase')) return 'vendor-supabase';
            if (id.includes('react-router')) return 'vendor-router';
            if (id.includes('@radix-ui')) return 'vendor-radix';
            if (id.includes('/zod/') || id.includes('node_modules/zod')) return 'vendor-zod';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
            return 'vendor-misc';
          },
        },
      },
    },
    server: {
      proxy: {
        '/api': apiTarget,
        '/auth': apiTarget,
      },
    },
  };
})

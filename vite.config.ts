import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { plotterBarCachePlugin } from './dev/barCache';
import { plotterMarketDataPlugin } from './dev/marketDataApi';
import { plotterTradeApiPlugin } from './dev/tradeApi';
import { plotterWorkspacePlugin } from './dev/workspaceApi';

const publicProxies = {
  '/api/backpack': {
    target: 'https://api.backpack.exchange',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/backpack/, ''),
  },
  '/api/fred': {
    target: 'https://fred.stlouisfed.org',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/fred/, ''),
  },
  // Kraken's public API sends no CORS headers, so it is proxied like Backpack.
  '/api/kraken': {
    target: 'https://api.kraken.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/kraken/, ''),
  },
};

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), '') };
  return {
    // File-backed workspaces and server-side market credentials stay out of the browser bundle.
    plugins: [react(), tailwindcss(), plotterWorkspacePlugin(), plotterBarCachePlugin(), plotterMarketDataPlugin({ env }), plotterTradeApiPlugin({ env })],
    // Fixed port: the sway hotkey and .desktop launcher deep-link http://localhost:5201.
    // 5199 was abandoned — the jobhunter project's rigs also grab spare 51xx ports,
    // and a foreign server on 5199 made the launcher open the wrong app.
    server: { port: 5201, strictPort: true, proxy: publicProxies },
    preview: { port: 5201, strictPort: true, proxy: publicProxies },
  };
});

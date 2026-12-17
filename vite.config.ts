import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { plotterMarketDataPlugin } from './dev/marketDataApi';
import { plotterWorkspacePlugin } from './dev/workspaceApi';

const backpackProxy = {
  '/api/backpack': {
    target: 'https://api.backpack.exchange',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/backpack/, ''),
  },
};

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), '') };
  return {
    // File-backed workspaces and server-side market credentials stay out of the browser bundle.
    plugins: [react(), tailwindcss(), plotterWorkspacePlugin(), plotterMarketDataPlugin({ env })],
    server: { proxy: backpackProxy },
    preview: { proxy: backpackProxy },
  };
});

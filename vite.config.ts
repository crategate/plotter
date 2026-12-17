import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { plotterWorkspacePlugin } from './dev/workspaceApi';

export default defineConfig({
  // The last plugin keeps workspaces in files during development, so drawings survive a restart on another port.
  plugins: [react(), tailwindcss(), plotterWorkspacePlugin()],
});

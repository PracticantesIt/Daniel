import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const base = env.APP_BASE_PATH || '/Daniel/inventarioIt/';
  return {
    root: 'client',
    base,
    plugins: [react()],
    build: { outDir: '../dist', emptyOutDir: true, sourcemap: false },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { [base + 'api']: { target: 'http://127.0.0.1:3001', changeOrigin: false } },
    },
  };
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the web app runs on 5173 and forwards /api to the server on 5178.
// In production the server serves the built files itself, so there is one process and one port.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:5178' } },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
});

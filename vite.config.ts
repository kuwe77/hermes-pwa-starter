import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
const api = `http://127.0.0.1:${process.env.HERMES_PWA_PORT || 9140}`;
export default defineConfig({
  plugins: [react()],
  server: { port: 5199, strictPort: true, proxy: { '/api': api, '/share': api } },
  build: { target: 'safari18', chunkSizeWarningLimit: 900 },
});

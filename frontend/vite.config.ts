/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { manualChunksForModule } from './src/config/manualChunks';

// Backend proxy 端口可通过 VITE_BACKEND_PORT 覆盖（demo 后端默认 8088，
// 见 scripts/start-demo.sh；常规开发默认 8000）。
const backendPort = process.env.VITE_BACKEND_PORT ?? '8000';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': `http://localhost:${backendPort}`,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: manualChunksForModule,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    testTimeout: 15000,
  },
});

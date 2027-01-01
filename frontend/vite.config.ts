/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { manualChunksForModule } from './src/config/manualChunks';

// 后端端口，默认和 scripts/start-demo.sh 一样是 8088。后端换了端口，就用 VITE_BACKEND_PORT 指过去。
const backendPort = process.env.VITE_BACKEND_PORT ?? '8088';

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

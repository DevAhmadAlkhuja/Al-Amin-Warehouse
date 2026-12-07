import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  main: {
    build: {
      externalizeDeps: { exclude: ['@fontsource-variable/cairo'] },
      rollupOptions: { input: resolve('electron/main/index.ts') },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { input: resolve('electron/preload/index.ts') },
    },
  },
  renderer: {
    root: resolve('src'),
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    plugins: [
      react(),
      tailwind(),
      {
        name: 'local-development-csp',
        apply: 'serve',
        transformIndexHtml: (html) =>
          html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
            .replace("connect-src 'none'", "connect-src 'self' ws://127.0.0.1:5173")
            .replace("connect-src inventory-ml:", "connect-src inventory-ml: 'self' ws://127.0.0.1:5173"),
      },
    ],
    build: { rollupOptions: { input: {
      index: resolve('src/index.html'), cutout: resolve('src/cutout.html'),
    } } },
  },
});

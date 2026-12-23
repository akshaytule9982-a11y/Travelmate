import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const rootDir = typeof import.meta.dirname === 'string' ? import.meta.dirname : process.cwd();
  // Ensure worker exists in public directory for MapLibre GL
  try {
    const srcWorker = path.resolve(rootDir, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs');
    const destWorkerJs = path.resolve(rootDir, 'public/maplibre-gl-worker.js');
    if (fs.existsSync(srcWorker) && !fs.existsSync(destWorkerJs)) {
      fs.copyFileSync(srcWorker, destWorkerJs);
    }
  } catch (e) {
    // ignore
  }

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@/lib': path.resolve(rootDir, 'src/lib'),
        '@': path.resolve(rootDir, 'src'),
      },
    },
    build: {
      sourcemap: false,
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

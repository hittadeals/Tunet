import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { brotliCompressSync, gzipSync } from 'zlib';
import { visualizer } from 'rollup-plugin-visualizer';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));
const analyze = process.env.ANALYZE === 'true';

// Precompress build output so Express can serve .br/.gz without runtime CPU cost.
const compressibleFile = /\.(js|css|html|json|svg)$/;
const precompress = () => ({
  name: 'precompress',
  apply: 'build',
  closeBundle() {
    const distDir = resolve('dist');
    const walk = (dir) =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
      );

    for (const file of walk(distDir)) {
      if (!compressibleFile.test(file) || file.endsWith('sw.js')) continue;
      const content = readFileSync(file);
      if (content.length < 1024) continue;
      writeFileSync(`${file}.gz`, gzipSync(content, { level: 9 }));
      writeFileSync(`${file}.br`, brotliCompressSync(content));
    }

    // A small list of lazily loaded chunks the service worker can warm in the
    // background after install. Skip very large media/3D chunks so installing
    // an update stays cheap on mobile connections.
    const assetsDir = join(distDir, 'assets');
    let precache = [];
    try {
      precache = readdirSync(assetsDir)
        .filter((name) => /\.(js|css)$/.test(name))
        .map((name) => {
          const size = statSync(join(assetsDir, name)).size;
          return { url: `./assets/${name}`, size };
        })
        .filter((entry) => entry.size <= 160 * 1024)
        .sort((a, b) => a.size - b.size);
    } catch {
      precache = [];
    }
    writeFileSync(
      join(distDir, 'precache-manifest.json'),
      JSON.stringify({ generatedAt: Date.now(), assets: precache })
    );

    // Stamp the service worker with this build so every deploy produces a
    // byte-different worker. Browsers only notice a new worker when the script
    // changes, and an installed PWA that is resumed from the background never
    // re-navigates: without this the phone kept running the chunks that were
    // cached the last time the worker happened to change. A fresh cache name
    // also drops the previous build's chunks on activate.
    let buildId = 'dev';
    try {
      const html = readFileSync(join(distDir, 'index.html'), 'utf8');
      buildId = html.match(/assets\/index-([A-Za-z0-9_-]+)\.js/)?.[1] || buildId;
    } catch {
      // Keep the fallback id; the worker still updates when sw.js changes.
    }
    const swPath = join(distDir, 'sw.js');
    try {
      const source = readFileSync(swPath, 'utf8');
      writeFileSync(
        swPath,
        source.replace(/const CACHE_NAME = '[^']*';/, `const CACHE_NAME = 'tunet-pwa-${buildId}';`)
      );
    } catch {
      // No worker in this build (e.g. library mode); nothing to stamp.
    }
  },
});

export default defineConfig({
  base: './',
  plugins: [
    react(),
    precompress(),
    analyze &&
      visualizer({
        filename: 'dist/bundle-report.html',
        gzipSize: true,
        brotliSize: true,
      }),
  ].filter(Boolean),
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;

          if (id.includes('react-router')) {
            return 'vendor-router';
          }

          if (id.includes('@remix-run/router')) {
            return 'vendor-router';
          }

          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('/node_modules/prop-types/') ||
            id.includes('/node_modules/react-is/') ||
            id.includes('/node_modules/use-sync-external-store/')
          ) {
            return 'vendor-react';
          }

          if (id.includes('home-assistant-js-websocket')) {
            return 'vendor-ha-ws';
          }

          if (id.includes('leaflet')) {
            return 'vendor-leaflet';
          }

          if (id.includes('lucide-react')) {
            return 'vendor-icons-lucide';
          }

          if (id.includes('@mdi/js')) {
            return 'vendor-icons-mdi-js';
          }

          if (id.includes('@mdi/react')) {
            return 'vendor-icons-mdi-react';
          }

          if (id.includes('react-icons/fa6')) {
            return 'vendor-icons-react-fa6';
          }

          if (id.includes('react-icons/md')) {
            return 'vendor-icons-react-md';
          }

          if (id.includes('react-icons/fi')) {
            return 'vendor-icons-react-fi';
          }

          if (id.includes('react-icons/bi')) {
            return 'vendor-icons-react-bi';
          }

          if (id.includes('react-icons/cg')) {
            return 'vendor-icons-react-cg';
          }

          if (id.includes('react-icons/ri')) {
            return 'vendor-icons-react-ri';
          }

          if (id.includes('react-icons/tb')) {
            return 'vendor-icons-react-tb';
          }

          if (id.includes('react-icons/bs')) {
            return 'vendor-icons-react-bs';
          }

          if (id.includes('react-icons/gi')) {
            return 'vendor-icons-react-gi';
          }

          if (id.includes('react-icons')) {
            return 'vendor-icons-react-misc';
          }

          if (
            id.includes('/node_modules/dayjs/') ||
            id.includes('/node_modules/date-fns/') ||
            id.includes('/node_modules/lodash/') ||
            id.includes('/node_modules/lodash-es/') ||
            id.includes('/node_modules/clsx/') ||
            id.includes('/node_modules/nanoid/') ||
            id.includes('/node_modules/tslib/')
          ) {
            return 'vendor-utils';
          }

          return;
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/__tests__/setup.js',
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary'],
      include: ['src/**/*.{js,jsx,ts,tsx}'],
      exclude: [
        'src/generated/**',
        'src/**/*.test.*',
        'src/__tests__/**',
      ],
      thresholds: {
        statements: 38,
        branches: 32,
        functions: 34,
        lines: 40,
      },
    },
  },
});

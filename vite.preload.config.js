import { defineConfig } from 'vite';

// https://vitejs.dev/config/
export default defineConfig({
  build: {
    lib: {
      entry: 'electron/preload.js',
      formats: ['cjs'],
      fileName: () => 'preload.js',
    },
    outDir: '.vite/build',
    emptyOutDir: false,
    target: 'node20',
    rollupOptions: {
      external: [
        'electron',
        'path',
        'fs',
        'os',
        'child_process',
        'https',
        'http',
        'url',
        'stream',
        'util',
        'events',
        'crypto',
        'buffer',
        'net',
        'tls',
        'zlib',
      ],
    },
    minify: false,
    sourcemap: true,
  },
});

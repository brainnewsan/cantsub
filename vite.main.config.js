import { defineConfig } from 'vite';

// https://vitejs.dev/config/
export default defineConfig({
  build: {
    lib: {
      entry: 'electron/main.js',
      formats: ['cjs'],
      fileName: () => 'main.js',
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
        'string_decoder',
        'querystring',
        'assert',
        'module',
        'ffmpeg-static',
        'nodejs-whisper',
        'electron-store',
      ],
    },
    commonjsOptions: {
      ignoreDynamicRequires: true,
    },
    minify: false,
    sourcemap: true,
  },
});

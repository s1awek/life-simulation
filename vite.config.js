import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages: the original simulation (index.html) and the v2 meadow (v2.html)
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        v2: resolve(import.meta.dirname, 'v2.html'),
      },
    },
  },
});

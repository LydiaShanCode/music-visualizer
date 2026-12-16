import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    rollupOptions: { input: { main: 'index.html', patterns: 'patterns.html', water: 'water.html' } },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});

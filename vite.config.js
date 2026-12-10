import { defineConfig } from 'vite';

// Relative asset paths work both locally and on GitHub Pages (/spark-finder-arena/).
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
});

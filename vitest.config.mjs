import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // Automatic JSX runtime → test files don't need to import React.
  //
  // loader:'jsx' over our own .js files because most panel components are .js containing
  // JSX — Next's compiler accepts that, but esbuild picks its loader from the extension
  // and would reject the first '<' as a syntax error. Scoped to app/components/lib so
  // node_modules keeps its normal .js handling.
  esbuild: {
    jsx: 'automatic',
    loader: 'jsx',
    // Vite's default include is /\.(m?ts|[jt]sx)$/ — plain .js is deliberately excluded,
    // which is why this needs widening rather than just setting loader.
    include: /\.[jt]sx?$/,
    exclude: [/node_modules/],
  },
  resolve: {
    // mirror jsconfig.json "@/*": ["./*"]
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.js'],
    include: ['components/**/*.contract.test.jsx', 'lib/**/*.test.js'],
  },
});

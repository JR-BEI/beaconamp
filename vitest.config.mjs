import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Automatic JSX runtime → test files don't need to import React.
  //
  // JSX over our own .js files because most components are .js containing JSX: Next's
  // compiler accepts that, but Vite picks the parser from the extension and would reject the
  // first '<' as a syntax error. node_modules keeps its normal .js handling.
  // Vitest 5 compiles with oxc (the esbuild block is ignored), so the same widening is set here:
  // lang 'jsx' for our .js files, outside node_modules.
  oxc: {
    jsx: { runtime: 'automatic' },
    lang: 'jsx',
    include: /\.[jt]sx?$/,
    exclude: [/node_modules/],
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.js'],
    include: ['components/**/*.contract.test.jsx', 'lib/**/*.test.js'],
  },
});

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: [
      {
        // The npm entry of mammoth expects Node streams in tests; the browser bundle
        // accepts the same ArrayBuffer input as the production browser build.
        find: /^mammoth$/,
        replacement: fileURLToPath(new URL('./node_modules/mammoth/mammoth.browser.js', import.meta.url)),
      },
    ],
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
});

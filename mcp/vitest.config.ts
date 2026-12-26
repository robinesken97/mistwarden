// Added for Mistwarden on 2026-12-26.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// '@' is the app's source: test/coords.test.ts runs the app's own grid
// calibration beside this server's copy.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../frontend/src', import.meta.url)) } },
});

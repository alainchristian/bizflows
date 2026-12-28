import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Tests assert on the in-memory adapters (e.g. MemoryEmailProvider's
    // sentMessages), so force them regardless of the native dev .env's
    // local/file drivers. Process env wins over .env in ConfigModule.
    env: {
      STORAGE_DRIVER: 'memory',
      EMAIL_DRIVER: 'memory',
    },
  },
});

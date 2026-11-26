import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Integration tests launch their own Node processes and need enough CPU to start under load.
    maxWorkers: 4,
  },
});

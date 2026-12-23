import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Integration tests launch their own Node processes and need enough CPU to start under load.
    maxWorkers: 4,
    // The tests assert outcomes, not speed; the default 5 s fails correct tests on a busy machine.
    testTimeout: 20_000,
  },
});

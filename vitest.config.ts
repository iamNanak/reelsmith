import { defineConfig } from 'vitest/config';

const sourceCondition = { conditions: ['@reelsmith/source'] };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: sourceCondition,
        test: {
          name: 'unit',
          include: ['packages/*/src/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
          exclude: ['**/*.int.test.ts', '**/node_modules/**'],
        },
      },
      {
        // Adapter tests that run real binaries (ffmpeg, whisper-cli, the Swift helper).
        // Each file skips itself with describe.skipIf when its binary is missing.
        resolve: sourceCondition,
        test: {
          name: 'integration',
          include: ['packages/*/test/integration/**/*.int.test.ts'],
          testTimeout: 120_000,
        },
      },
      {
        resolve: sourceCondition,
        test: {
          name: 'golden',
          include: ['tests/golden/**/*.test.ts'],
        },
      },
    ],
  },
});

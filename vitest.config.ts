import { defineConfig } from 'vitest/config';

// Tests run TypeScript sources directly. Vitest's node (SSR) resolver ignores `resolve.conditions`,
// so the condition is set for both; without it, imports of other workspace packages need dist/.
const sourceCondition = { conditions: ['@reelsmith/source'] };
const sourceResolution = { resolve: sourceCondition, ssr: { resolve: sourceCondition } };

// GitHub's Windows runners run the unit suite several times slower than a laptop, and a
// different handful of tests ran past the 5 s default on each run. Locally and on the other
// runners the default stays, so a test that really hangs is still caught fast.
const slowRunner = process.env['CI'] !== undefined && process.platform === 'win32';
const unitTimeoutMs = slowRunner ? 20_000 : 5_000;

export default defineConfig({
  test: {
    projects: [
      {
        ...sourceResolution,
        test: {
          name: 'unit',
          testTimeout: unitTimeoutMs,
          include: [
            'packages/*/src/**/*.test.ts',
            'packages/*/test/**/*.test.ts',
            'apps/*/src/**/*.test.ts',
            'apps/*/server/**/*.test.ts',
          ],
          exclude: ['**/*.int.test.ts', '**/node_modules/**'],
        },
      },
      {
        // Adapter tests that run real binaries (ffmpeg, whisper-cli, the Swift helper).
        // Each file skips itself with describe.skipIf when its binary is missing.
        ...sourceResolution,
        test: {
          name: 'integration',
          include: ['packages/*/test/integration/**/*.int.test.ts'],
          testTimeout: 120_000,
        },
      },
      {
        ...sourceResolution,
        test: {
          name: 'golden',
          include: ['tests/golden/**/*.test.ts'],
        },
      },
    ],
  },
});

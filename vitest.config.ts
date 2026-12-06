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

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../../smoke/flow.js';
import { stylesDirFor } from '../../smoke/styles-dir.js';

const root = repoRoot(import.meta.dirname);

describe('stylesDirFor', () => {
  it('uses REELSMITH_STYLES_DIR when it is set', () => {
    expect(stylesDirFor('billboard', root, { REELSMITH_STYLES_DIR: '/my/styles' })).toBe(
      '/my/styles',
    );
  });

  it('finds billboard-fixture in render test fixtures', () => {
    expect(stylesDirFor('billboard-fixture', root, {})).toBe(
      join(root, 'packages/render/test/fixtures/static-style'),
    );
  });

  it('falls back to styles/ for an unknown style, so the server names the problem', () => {
    expect(stylesDirFor('nope', root, {})).toBe(join(root, 'styles'));
  });
});

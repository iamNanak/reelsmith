import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRepoRoot } from '../../scripts/repo-root.js';

describe('findRepoRoot', () => {
  it('finds the folder holding pnpm-workspace.yaml from anywhere below it', () => {
    const root = findRepoRoot(join(import.meta.dirname, 'deeper', 'still'));
    expect(existsSync(join(root, 'pnpm-workspace.yaml'))).toBe(true);
    expect(existsSync(join(root, 'packages', 'analyze'))).toBe(true);
  });

  it('throws when started outside any workspace (a bug in the caller)', () => {
    expect(() => findRepoRoot('/')).toThrow('pnpm-workspace.yaml');
  });
});

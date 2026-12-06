import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const GPL_ENCODERS = /libx26[45]/;

describe('licence guard: no GPL encoders', () => {
  it('no source file in packages/encode/src mentions libx264 or libx265', () => {
    const root = join(import.meta.dirname, '..', 'src');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(join(root, file), 'utf8'), file).not.toMatch(GPL_ENCODERS);
    }
  });
});

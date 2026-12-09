import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { injectSlots, type SlotValues } from '../src/domain/lottie-inject.js';

/**
 * Hook-card filling (box: sizing, colours) must not change a cue that passes no boxes and no
 * colours: Mural and the billboard fixture fill to the same bytes as before box: support. The
 * billboard hash was taken from injectSlots before that change (main at 88ab141); Mural may be
 * re-exported by the designer, so it is checked against its own file instead of a pinned hash.
 */
const MURAL = new URL('../../../styles/mural/template.json', import.meta.url);
const BILLBOARD = new URL(
  './fixtures/static-style/billboard-fixture/template.json',
  import.meta.url,
);
const BILLBOARD_STORE_SHA256 = 'e6553770f312dc4fe59d634991c9d5e74358aa974b1d4f41073b8fe443124961';

function read(file: URL): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function filled(file: URL, values: SlotValues): string {
  const result = injectSlots(read(file), values);
  if (!result.ok) throw new Error(result.error.message);
  return JSON.stringify(result.value);
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

describe('injectSlots without boxes or colours', () => {
  it('fills the billboard fixture to the same bytes as before box: support', () => {
    expect(sha256(filled(BILLBOARD, { texts: { hero: 'store' }, colors: {} }))).toBe(
      BILLBOARD_STORE_SHA256,
    );
  });

  it.each([
    ['mural', MURAL],
    ['billboard', BILLBOARD],
  ])('leaves %s untouched apart from the text', (_, file) => {
    expect(filled(file, { texts: {}, colors: {} })).toBe(JSON.stringify(read(file)));
    expect(filled(file, { texts: {}, colors: {}, boxes: {} })).toBe(JSON.stringify(read(file)));
    const store = filled(file, { texts: { hero: 'store' }, colors: {} });
    expect(filled(file, { texts: { hero: 'store' }, colors: {}, boxes: {} })).toBe(store);
  });
});

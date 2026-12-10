// Mural's stand-in broll.json (decision 0014) loads with the style, and every sound it names
// exists in the encode SFX index.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createStyleRegistry } from '../src/application/style-registry.js';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';

const STYLES = fileURLToPath(new URL('../../../styles', import.meta.url));
const SFX = fileURLToPath(new URL('../../encode/assets/sfx/index.json', import.meta.url));

async function broll() {
  const style = await createFsStyleSource({ stylesDir: STYLES }).readStyle('mural');
  if (!style.ok) throw new Error(`${style.error.code}: ${style.error.message}`);
  return style.value.broll;
}

describe("Mural's stand-in broll.json", () => {
  it('parses: default fade; transitions none, fade, slide, appear, zoom-out', async () => {
    const style = await broll();
    expect(style?.defaultTransition).toBe('fade');
    expect(Object.keys(style?.transitions ?? {})).toEqual([
      'none',
      'fade',
      'slide',
      'appear',
      'zoom-out',
    ]);
    expect(style?.transitions.slide).toMatchObject({ durationMs: 320, leadMs: 120, gainDb: -10 });
    expect(Object.keys(style?.card.boxes ?? {}).sort()).toEqual(
      ['1:1', '16:9', '4:3', '4:5', '9:16'].sort(),
    );
  });

  it('names only sounds that exist in the SFX index', async () => {
    const index = JSON.parse(readFileSync(SFX, 'utf8')) as { assets: { id: string }[] };
    const ids = new Set(index.assets.map((asset) => asset.id));
    for (const transition of Object.values((await broll())?.transitions ?? {})) {
      expect(transition.sound === 'none' || ids.has(transition.sound)).toBe(true);
    }
  });

  it('has a one-line guide and a stand-in note', async () => {
    expect((await broll())?.guide).toMatch(/\S/);
    expect(readFileSync(`${STYLES}/mural/broll.json`, 'utf8')).toContain('Engineering stand-in');
  });
});

describe('style summary: B-roll transitions', () => {
  it('lists Mural transitions with labels and sounds; empty for billboard-fixture', async () => {
    const fixtures = fileURLToPath(new URL('./fixtures/static-style', import.meta.url));
    const registry = createStyleRegistry([
      createFsStyleSource({ stylesDir: STYLES }),
      createFsStyleSource({ stylesDir: fixtures }),
    ]);
    const all = await registry.summaries();
    const mural = all.find((style) => style.id === 'mural');
    expect(mural?.brollTransitions.map((t) => t.id)).toEqual([
      'none',
      'fade',
      'slide',
      'appear',
      'zoom-out',
    ]);
    expect(mural?.brollTransitions).toContainEqual({
      id: 'slide',
      label: 'Slide',
      sound: 'whoosh',
    });
    const plain = all.find((style) => style.id === 'billboard-fixture');
    expect(plain?.brollTransitions).toEqual([]);
  });
});

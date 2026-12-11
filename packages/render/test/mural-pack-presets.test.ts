// Emphasis-only looks warn like keyword when a plan marks no emphasis words.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';

const STYLES = fileURLToPath(new URL('../../../styles', import.meta.url));

async function designOf(id: string) {
  const style = await createFsStyleSource({ stylesDir: STYLES }).readStyle('mural');
  if (!style.ok) throw new Error(`${style.error.code}: ${style.error.message}`);
  const design = style.value.captions?.presets.get(id)?.design;
  if (design === undefined) throw new Error(`no preset ${id}`);
  return design;
}

describe("Mural's style-pack presets", () => {
  it('pick their engine kinds', async () => {
    expect((await designOf('word-cut')).highlight).toMatchObject({ kind: 'pop', curve: 'slam' });
    expect((await designOf('marker-sweep')).highlight).toMatchObject({ kind: 'marker' });
    expect((await designOf('karaoke-fill')).highlight).toEqual({ kind: 'fill' });
    expect((await designOf('soft-build')).highlight).toMatchObject({ kind: 'build' });
    expect((await designOf('handwritten')).wobble).toEqual({ deg: 2, px: 4 });
    expect((await designOf('bold-stack')).emphasisScale).toBe(1.25);
    expect((await designOf('neon')).treatment).toMatchObject({ kind: 'glow' });
    expect((await designOf('word-boxes')).treatment).toMatchObject({ kind: 'box', shape: 'word' });
    expect((await designOf('gradient')).emphasisGradient).toBeDefined();
    // Blur-in leaves out `ms`: it enters on the shared motion table's caption-word length.
    expect((await designOf('blur-in')).highlight).toEqual({
      kind: 'build',
      ms: 220,
      risePx: 16,
      blurPx: 12,
    });
  });

  it('use their own OFL fonts, sentence case where the look is quiet', async () => {
    expect((await designOf('handwritten')).fontFamily).toBe('Caveat-Bold');
    expect(await designOf('minimal')).toMatchObject({
      fontFamily: 'Inter-SemiBold',
      uppercase: false,
    });
    expect((await designOf('minimal')).stroke).toBeUndefined();
    expect((await designOf('neon')).fontFamily).toBe('Poppins-Bold');
    expect((await designOf('bold-stack')).fontFamily).toBe('Montserrat-Black');
  });
});

// Mural's shipped caption presets parse, and its default ("classic") is the look Mural had before
// presets existed (styles/mural/captions.json at 9f1c6aa), so old plans render unchanged.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';

const STYLES = fileURLToPath(new URL('../../../styles', import.meta.url));

/** Mural's captions.json before presets (commit 9f1c6aa). */
const BEFORE = {
  font: 'fonts/Anton-Regular.ttf',
  sizePx: 88,
  lineHeight: 1.15,
  color: '#FFFFFF',
  highlightColor: '#FFE14D',
  stroke: { color: '#111111', widthPx: 5 },
  bottomY: 1480,
  uppercase: true,
};

async function captionsOf(stylesDir: string) {
  const style = await createFsStyleSource({ stylesDir }).readStyle('mural');
  if (!style.ok) throw new Error(`${style.error.code}: ${style.error.message}`);
  if (style.value.captions === undefined) throw new Error('mural has no captions.json');
  return style.value.captions;
}

describe("Mural's caption presets", () => {
  it('parses every stand-in preset, with classic the default', async () => {
    const set = await captionsOf(STYLES);
    expect(set.defaultId).toBe('classic');
    expect([...set.presets.keys()]).toEqual([
      'classic',
      'karaoke-box',
      'word-pop',
      'reveal',
      'keyword',
      'word-cut',
      'marker-sweep',
      'karaoke-fill',
      'soft-build',
      'handwritten',
      'minimal',
      'bold-stack',
      'neon',
      'word-boxes',
      'gradient',
      'blur-in',
    ]);
  });

  it('classic resolves to exactly the design Mural had before presets', async () => {
    const before = mkdtempSync(join(tmpdir(), 'mural-before-'));
    onTestFinished(() => {
      rmSync(before, { recursive: true, force: true });
    });
    cpSync(join(STYLES, 'mural'), join(before, 'mural'), { recursive: true });
    writeFileSync(join(before, 'mural', 'captions.json'), JSON.stringify(BEFORE));
    const old = await captionsOf(before);
    const now = await captionsOf(STYLES);

    expect(old.defaultId).toBe('default');
    // The second-line (translation) look is new; every other field is unchanged.
    const classic = { ...now.presets.get('classic')?.design, translation: undefined };
    expect(classic).toEqual({ ...old.presets.get('default')?.design, translation: undefined });
  });

  it('every preset draws a second line; karaoke-box has dark text for its yellow plate', async () => {
    const { presets } = await captionsOf(STYLES);
    for (const [id, preset] of presets) {
      expect(preset.design.translation, id).toBeDefined();
    }
    const base = { sizePx: 62, lineHeight: 1.2, gapPx: 12, maxLines: 2, uppercase: false };
    expect(presets.get('classic')?.design.translation).toMatchObject({
      ...base,
      color: '#FFFFFF',
    });
    const plate = presets.get('karaoke-box')?.design.translation;
    expect(plate).toMatchObject({ ...base, gapPx: 14, color: '#111111' });
    expect(plate?.gapPx).toBeGreaterThanOrEqual(2 * 6);
  });

  it('the stand-ins pick the axes the guide describes', async () => {
    const { presets } = await captionsOf(STYLES);
    const design = (id: string) => presets.get(id)?.design;
    expect(design('karaoke-box')).toMatchObject({
      lines: { kind: 'lines', max: 1, chars: 18 },
      treatment: { kind: 'box', shape: 'line' },
      highlight: { kind: 'karaoke' },
    });
    expect(design('word-pop')).toMatchObject({
      lines: { kind: 'word' },
      highlight: { kind: 'pop' },
    });
    expect(design('reveal')).toMatchObject({
      treatment: { kind: 'outline' },
      highlight: { kind: 'reveal' },
    });
    expect(design('keyword')).toMatchObject({
      lines: { kind: 'lines', max: 1, chars: 22 },
      highlightColor: '#111111',
      highlight: { kind: 'keyword', style: 'pill', color: '#FFE14D' },
    });
  });
});

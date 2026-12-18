// Mural's shipped caption presets parse, and its default ("classic") is the look Mural had before
// presets existed (styles/mural/captions.json at 9f1c6aa), so old plans render unchanged.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createFsStyleSource } from '../src/adapters/fs-style-source.adapter.js';
import { createStyleCaptionBand } from '../src/application/style-caption-band.js';
import { DEFAULT_CAPTION_DESIGN } from '../src/domain/caption-paint.js';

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

/** Classic's baseline, raised from 1480 so its band clears the apps' bottom UI. */
const CLASSIC_BOTTOM_Y = 1468;
/** TikTok, Reels and Shorts cover the bottom 22 % of a 9:16 frame (mcp's safe-zones.ts). */
const APP_UI_TOP = Math.floor(0.78 * 1920);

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
      'small-plain',
      'bold-stack',
      'neon',
      'word-boxes',
      'gradient',
      'blur-in',
      'highlighter',
      'tape',
      'brush',
    ]);
  });

  it('mural presets include small-plain and it parses', async () => {
    const set = await captionsOf(STYLES);
    const design = set.presets.get('small-plain')?.design;
    expect(design?.lines).toEqual({ kind: 'lines', max: 1, chars: 16 });
    expect(design?.treatment.kind).toBe('box');
  });

  it('mural has highlighter, tape and brush presets; each parses with its shape', async () => {
    const set = await captionsOf(STYLES);
    const want = [
      ['highlighter', 'highlighter', 300, '#FFE14D', '#111111'],
      ['tape', 'tape', 260, '#F0E4C8', '#222222'],
      ['brush', 'brush', 320, '#E5322D', '#FFFFFF'],
    ] as const;
    for (const [id, shape, ms, color, text] of want) {
      const design = set.presets.get(id)?.design;
      expect(design?.lines, id).toEqual({ kind: 'lines', max: 2, chars: 20 });
      expect(design?.treatment.kind, id).toBe('strong');
      expect(design?.highlightColor, id).toBe(text);
      expect(design?.highlight, id).toMatchObject({
        kind: 'keyword',
        style: 'pill',
        color,
        shape,
        ms,
      });
      expect(set.presets.get(id)?.description, id).toContain('Needs captions.emphasis');
    }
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
    // The second-line (translation) look is new and bottomY moved up clear of the apps' UI;
    // every other field is unchanged.
    const classic = { ...now.presets.get('classic')?.design, translation: undefined };
    const was = old.presets.get('default')?.design;
    const raised = (was?.bottomInsetPx ?? 0) + BEFORE.bottomY - CLASSIC_BOTTOM_Y;
    expect(classic).toEqual({ ...was, bottomInsetPx: raised, translation: undefined });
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

  it("the default preset's caption band clears the apps' bottom UI, with or without a second line", async () => {
    const styles = createFsStyleSource({ stylesDir: STYLES });
    const band = createStyleCaptionBand({ styles, fallback: DEFAULT_CAPTION_DESIGN });
    for (const bilingual of [false, true]) {
      const box = await band('mural', '9:16', { bilingual });
      expect((box?.y ?? 0) + (box?.height ?? 0), String(bilingual)).toBeLessThanOrEqual(APP_UI_TOP);
    }
  });
});

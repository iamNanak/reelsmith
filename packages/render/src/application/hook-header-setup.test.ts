import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutHookHeader } from '../domain/hook-header.js';
import type { HookCue } from '../domain/hook-cue.js';
import type { ImageSource } from '../ports/display-list-painter.port.js';
import type { DisplayFont } from '../ports/visual-frames.port.js';
import type { FontFiles } from './cue-fonts.js';
import { hookHeaderDraw, hookHeaderPart, hookNumberFont } from './hook-header-setup.js';
import type { HookHeaderDraw } from './passes/hook-header-pass.js';
import type { PreparedCue } from './prepare-cues.js';

const ANTON = new Uint8Array(
  readFileSync(
    new URL(
      '../../test/fixtures/static-style/presets-fixture/fonts/Anton-Regular.ttf',
      import.meta.url,
    ),
  ),
);
const LATIN = new Uint8Array([3]);
const files: FontFiles = { bundled: [{ role: 'latin', bytes: LATIN }], style: new Map() };

function painter(seen: DisplayFont[]) {
  return {
    measureDisplayText: (text: string, font: DisplayFont) => {
      seen.push(font);
      return text.length * font.sizePx * 0.5;
    },
  };
}

describe('hookNumberFont', () => {
  it("measures the number as the painter draws it, in the hook's own font, with its metrics", () => {
    const seen: DisplayFont[] = [];
    const fonts = { 'reelsmith-devanagari': new Uint8Array([2]), 'Anton-Regular': ANTON };
    const number = hookNumberFont(painter(seen), fonts, files);
    expect(number.font).toEqual({ family: 'Anton', weight: 400 });
    expect(number.measure('12', 100)).toBe(100);
    expect(seen).toEqual([{ family: 'Anton', weight: 400, sizePx: 100 }]);
    expect(number.metrics?.ascentEm).toBeGreaterThan(0.8);
    expect(number.metrics?.capHeightEm).toBeGreaterThan(0.5);
  });

  it('falls back to the bundled Latin face when the hook names only bundled fonts', () => {
    const seen: DisplayFont[] = [];
    const number = hookNumberFont(painter(seen), { 'reelsmith-devanagari': ANTON }, files);
    number.measure('1', 10);
    expect(seen).toEqual([{ family: 'RS Latin', weight: 700, sizePx: 10 }]);
    expect(number.font.family).toBe('RS Latin');
    expect(number).not.toHaveProperty('metrics');
  });
});

const layout = layoutHookHeader({
  ...{ image: true, count: true, textTopY: 1000, safeTop: 0, centreX: 540 },
  ...{ maxWidth: 900, minTextPx: 77 },
});
if (layout === undefined) throw new Error('no layout');
const header = { layout, exit: { fromMs: 2800, toMs: 3300 } };

const HOOK = { colors: {}, count: { from: 0, to: 9, grouping: 'none' } } as unknown as HookCue;

function cue(hook: HookCue | undefined): PreparedCue {
  const schedule = { visibleFromMs: 400, visibleToMs: 3700 } as PreparedCue['schedule'];
  return {
    key: 'hook/hook',
    schedule,
    lottie: {},
    template: {},
    layer: 'front',
    ...(hook && { hook }),
  };
}

describe('hookHeaderDraw', () => {
  const number = hookNumberFont(painter([]), {}, files);

  it("carries the placed header, the hook's visible range and the number font", () => {
    const draw = hookHeaderDraw(cue(HOOK), header, number);
    expect(draw).toMatchObject({ header, cue: HOOK, visibleFromMs: 400, visibleToMs: 3700 });
    expect(draw?.font).toEqual(number.font);
  });

  it('is undefined without a placed header or a hook', () => {
    expect(hookHeaderDraw(cue(HOOK), undefined, number)).toBeUndefined();
    expect(hookHeaderDraw(cue(undefined), header, number)).toBeUndefined();
  });
});

describe('hookHeaderPart', () => {
  const dot = { width: 1, height: 1, data: new Uint8Array(4) };
  const base = hookHeaderDraw(cue(HOOK), header, hookNumberFont(painter([]), {}, files));
  if (base === undefined) throw new Error('no draw');
  const withImage = (image: NonNullable<HookCue['image']>): HookHeaderDraw => ({
    ...base,
    cue: { ...base.cue, image },
  });

  it('nothing to add without a header', async () => {
    expect(await hookHeaderPart({}, undefined)).toEqual({});
  });

  it('loads an emoji picture from the emoji pack, by its code', async () => {
    const asked: string[][] = [];
    const emojiImages = {
      load: (codes: readonly string[]) => {
        asked.push([...codes]);
        const images: ImageSource = { image: (ref) => (ref === 'emoji:1f525' ? dot : undefined) };
        return Promise.resolve({ images, missing: [] });
      },
    };
    const part = await hookHeaderPart({ emojiImages }, withImage({ kind: 'emoji', code: '1f525' }));
    expect(asked).toEqual([['1f525']]);
    expect(part.hookHeader?.images.image('emoji:1f525')).toBe(dot);
  });

  it('reads a file picture through the render images; without an emoji pack it finds none', async () => {
    const images: ImageSource = { image: (ref) => (ref === '/a.png' ? dot : undefined) };
    const file = await hookHeaderPart({ images }, withImage({ kind: 'file', path: '/a.png' }));
    expect(file.hookHeader?.images.image('/a.png')).toBe(dot);
    const emoji = await hookHeaderPart({ images }, withImage({ kind: 'emoji', code: '1f525' }));
    expect(emoji.hookHeader?.images.image('emoji:1f525')).toBeUndefined();
  });
});

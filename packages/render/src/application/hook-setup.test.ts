import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HookCue } from '../domain/hook-cue.js';
import { isObject, objectsIn } from '../domain/lottie-json.js';
import { graphemeCount } from '../domain/scripts.js';
import type { FontFiles } from './cue-fonts.js';
import { loadHookLottie } from './hook-setup.js';
import type { PreparedCue } from './prepare-cues.js';

const PILLS = new URL(
  '../../test/fixtures/static-style/presets-fixture/hooks/pills.json',
  import.meta.url,
);
const template: unknown = JSON.parse(readFileSync(PILLS, 'utf8'));

const ANTON = new Uint8Array([1]);
const DEVANAGARI = new Uint8Array([2]);
const files: FontFiles = {
  bundled: [
    { role: 'latin', bytes: new Uint8Array([3]) },
    { role: 'devanagari', bytes: DEVANAGARI },
  ],
  style: new Map([['Anton-Regular', ANTON]]),
};

/** Records which font bytes each measurement used; 0.5 × size a grapheme. */
function painter(seen: Uint8Array[]) {
  return {
    measureCueText: (request: { text: string; sizePx: number; font: { bytes: Uint8Array } }) => {
      seen.push(request.font.bytes);
      return graphemeCount(request.text) * request.sizePx * 0.5;
    },
  };
}

const HOOK: HookCue = {
  preset: 'pills',
  text: 'WAIT',
  palette: 'white',
  colors: { plate: '#FFFFFF', text: '#111111' },
  position: 'auto',
  positions: [{ name: 'upper', y: 520 }],
  captions: 'hide',
  maxLines: 3,
  lineStepPx: 132,
};

function cue(hook: HookCue): PreparedCue & { hook: HookCue } {
  const schedule = {} as PreparedCue['schedule'];
  return { key: 'hook/hook', schedule, lottie: template, template, layer: 'front', hook };
}

function lineFonts(lottie: unknown): unknown[] {
  const layers = objectsIn(isObject(lottie) ? lottie.layers : []);
  return layers
    .filter((layer) => String(layer.nm).startsWith('slot:line-'))
    .map((layer) => (layer.t as { d: { k: { s: { f: unknown } }[] } }).d.k[0]?.s.f);
}

describe('loadHookLottie', () => {
  it('breaks and measures Latin text in the style font', () => {
    const seen: Uint8Array[] = [];
    const loaded = loadHookLottie(painter(seen), cue(HOOK), { files, minTextPx: 77 });
    if (!loaded.ok) throw new Error(loaded.error.message);
    expect(lineFonts(loaded.value.lottie)).toEqual([
      'Anton-Regular',
      'Anton-Regular',
      'Anton-Regular',
    ]);
    expect(seen.every((bytes) => bytes === ANTON)).toBe(true);
    expect(JSON.stringify(loaded.value.lottie)).toContain('"t":"WAIT"');
  });

  it('switches every line to Noto Sans Devanagari when any word is Devanagari', () => {
    const seen: Uint8Array[] = [];
    const hook = { ...HOOK, text: 'Ye galti\nये गलती मत करना' };
    const loaded = loadHookLottie(painter(seen), cue(hook), { files, minTextPx: 77 });
    if (!loaded.ok) throw new Error(loaded.error.message);
    const fonts = lineFonts(loaded.value.lottie);
    expect(fonts).toEqual(['reelsmith-devanagari', 'reelsmith-devanagari', 'reelsmith-devanagari']);
    expect(loaded.value.fonts['reelsmith-devanagari']).toBe(DEVANAGARI);
    expect(seen).toContain(DEVANAGARI);
    expect(seen).toContain(ANTON); // the designer's placeholder, for the plate padding
  });
});

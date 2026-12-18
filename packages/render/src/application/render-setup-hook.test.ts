import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createFakePainter } from '../../test/fakes/fake-painter.js';
import type { HookCue } from '../domain/hook-cue.js';
import { layoutHookHeader } from '../domain/hook-header.js';
import type { HookPlacer, TextMeasure } from './hook-scene.js';
import type { PreparedCue } from './prepare-cues.js';
import { loadCues } from './render-setup.js';

const PILLS = new URL(
  '../../test/fixtures/static-style/presets-fixture/hooks/pills.json',
  import.meta.url,
);
const template: unknown = JSON.parse(readFileSync(PILLS, 'utf8'));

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
  count: { from: 0, to: 100, grouping: 'western' },
};

const CUE: PreparedCue = {
  key: 'hook/hook',
  schedule: { visibleFromMs: 0, visibleToMs: 3300 } as PreparedCue['schedule'],
  lottie: template,
  template,
  layer: 'front',
  hook: HOOK,
};

const layout = layoutHookHeader({
  ...{ image: false, count: true, textTopY: 1000, safeTop: 0, centreX: 540 },
  ...{ maxWidth: 900, minTextPx: 77 },
});
const header = layout && { layout, exit: { fromMs: 2800, toMs: 3300 } };

function load(placer: HookPlacer) {
  const files = {
    bundled: [{ role: 'latin' as const, bytes: new Uint8Array([3]) }],
    style: new Map(),
  };
  const job = { cues: [CUE], fitRules: {}, designSize: { width: 1080, height: 1920 } };
  const dest = { x: 0, y: 0, width: 1080, height: 1920 };
  const loaded = loadCues(createFakePainter(), job, { files, dest, hook: placer });
  if (!loaded.ok) throw new Error(loaded.error.message);
  return loaded.value;
}

describe('loadCues with a hook header', () => {
  it("hands the placer the number font's measure and returns the header to draw", () => {
    const measures: (TextMeasure | undefined)[] = [];
    const placer: HookPlacer = {
      key: 'hook/hook',
      place: (_lines, measure) => {
        measures.push(measure);
        return { shiftPx: 0, issues: [], ...(header === undefined ? {} : { header }) };
      },
    };
    const setup = load(placer);
    // The fake painter measures half the font size a character.
    expect(measures[0]?.('100', 100)).toBe(150);
    expect(setup.hookHeader?.header).toBe(header);
    expect(setup.hookHeader?.cue).toBe(HOOK);
    expect(setup.hookHeader?.visibleToMs).toBe(3300);
  });

  it('returns no header when the placer placed none', () => {
    const setup = load({ key: 'hook/hook', place: () => ({ shiftPx: 0, issues: [] }) });
    expect(setup).not.toHaveProperty('hookHeader');
  });
});

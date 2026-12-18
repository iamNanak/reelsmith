import { builtInBrollTransitions } from '@reelsmith/render';
import { afterEach, describe, expect, it } from 'vitest';
import { createRealStyleCatalog } from '../../src/adapters/real/real-style-catalog.adapter.js';
import type { StyleInfo } from '../../src/ports/catalog.port.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
});

const MURAL_TRANSITIONS = [
  { id: 'none', label: 'None', sound: 'none' },
  { id: 'fade', label: 'Fade', sound: 'none' },
  { id: 'slide', label: 'Slide', sound: 'whoosh' },
  { id: 'appear', label: 'Appear', sound: 'pop' },
  { id: 'zoom-out', label: 'Zoom out', sound: 'none' },
];

function style(id: string, brollTransitions: StyleInfo['brollTransitions']): StyleInfo {
  return { id, title: id, slots: {}, captionPresets: [], hookPresets: [], brollTransitions };
}

/** render's listStyles: mural has broll.json, plain has none. */
const engine = {
  listStyles: () => Promise.resolve([style('mural', MURAL_TRANSITIONS), style('plain', [])]),
};

describe('list_assets B-roll transitions', () => {
  it("prints each style's transitions with their sounds; a style without broll.json shows the built-in one", async () => {
    const styles = createRealStyleCatalog(engine, { builtIn: builtInBrollTransitions() });
    h = await startHarness({ overrides: { styles } });
    const result = await h.call('list_assets', {});
    expect(result.text).toContain(
      'mural B-roll transitions: none, fade, slide (whoosh), appear (pop), zoom-out',
    );
    expect(result.text).toContain('plain B-roll transitions: none, fade (built-in look');
    const listed = result.structured['styles'] as { id: string; brollTransitions: unknown[] }[];
    expect(listed.find((s) => s.id === 'mural')?.brollTransitions).toEqual(MURAL_TRANSITIONS);
    expect(listed.find((s) => s.id === 'plain')?.brollTransitions).toEqual([
      { id: 'none', label: 'None', sound: 'none' },
      { id: 'fade', label: 'Fade', sound: 'none' },
    ]);
  });
});

describe('real style catalog', () => {
  it('skips a style that cannot render and warns about it once', async () => {
    const broken = {
      ...style('golden', []),
      problem: { code: 'TEMPLATE_INVALID', message: 'template.json missing' },
    };
    const engine = { listStyles: () => Promise.resolve([broken, style('mural', [])]) };
    const warnings: unknown[] = [];
    const logger = {
      info: () => undefined,
      error: () => undefined,
      warn: (...a: unknown[]) => warnings.push(a),
    };
    const catalog = createRealStyleCatalog(engine, { builtIn: builtInBrollTransitions(), logger });
    expect((await catalog.listStyles()).map((s) => s.id)).toEqual(['mural']);
    await catalog.listStyles();
    expect(warnings).toEqual([
      [
        'style skipped: it cannot render',
        { styleId: 'golden', code: 'TEMPLATE_INVALID', message: 'template.json missing' },
      ],
    ]);
  });
});

describe('list_assets glyphs and entrances', () => {
  it('tells the agent about data.entrance, glyphs and find_icon', async () => {
    h = await startHarness();
    const result = await h.call('list_assets', {});
    expect(result.text).toContain('data.entrance: fade, rise, pop, bounce, slide-up, slide-left');
    expect(result.text).toContain('find_icon');
    expect(result.text).toContain('install_assets emoji:noto');
  });
});

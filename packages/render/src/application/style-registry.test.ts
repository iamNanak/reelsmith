import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';
import { implicitPresetSet } from '../domain/caption-presets.js';
import { DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import { builtInBrollTransitions, createStyleRegistry } from './style-registry.js';

function memory(name: string, styles: Record<string, unknown>): StyleSource {
  return {
    listStyleIds: () => Promise.resolve(Object.keys(styles)),
    readStyle(id): Promise<Result<StyleFiles, EngineError>> {
      const slotSchema = styles[id];
      if (slotSchema === 'broken') return Promise.resolve(err(engineError('TEMPLATE_INVALID', id)));
      return Promise.resolve(ok({ id, template: { from: name }, slotSchema }));
    },
  };
}

describe('style registry', () => {
  const builtIn = memory('built-in', { billboard: { title: 'Billboard' }, layercut: {} });
  const user = memory('user', { mine: { title: 'Mine' }, billboard: { title: 'Shadow' } });

  it('lists every style folder of every source, sorted, without duplicates', async () => {
    const registry = createStyleRegistry([builtIn, user]);
    expect(await registry.listStyleIds()).toEqual(['billboard', 'layercut', 'mine']);
  });

  it('reads a style from the first source that has it', async () => {
    const registry = createStyleRegistry([builtIn, user]);
    const billboard = await registry.readStyle('billboard');
    expect(billboard.ok && billboard.value.template).toEqual({ from: 'built-in' });
    const mine = await registry.readStyle('mine');
    expect(mine.ok && mine.value.template).toEqual({ from: 'user' });
  });

  it('answers STYLE_UNKNOWN with a did-you-mean for an id nobody has', async () => {
    const result = await createStyleRegistry([builtIn]).readStyle('bilboard');
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'STYLE_UNKNOWN',
      hint: 'Did you mean `billboard`?',
    });
  });

  it('summarises readable styles with their titles, skipping broken ones', async () => {
    const broken = memory('x', { zzz: 'broken' });
    const summaries = await createStyleRegistry([builtIn, broken]).summaries();
    expect(summaries.map((style) => [style.id, style.title])).toEqual([
      ['billboard', 'Billboard'],
      ['layercut', 'layercut'],
    ]);
  });

  it('picks up a new style folder without any code change', async () => {
    const styles: Record<string, unknown> = { billboard: {} };
    const registry = createStyleRegistry([memory('disk', styles)]);
    styles.fresh = { title: 'Fresh' };
    expect(await registry.listStyleIds()).toEqual(['billboard', 'fresh']);
  });

  it('catalogs broken styles too, with their problem', async () => {
    const broken = memory('x', { zzz: 'broken' });
    const catalog = await createStyleRegistry([builtIn, broken]).catalog();
    expect(catalog.map((style) => [style.id, style.problem?.code])).toEqual([
      ['billboard', undefined],
      ['layercut', undefined],
      ['zzz', 'TEMPLATE_INVALID'],
    ]);
    expect(catalog[2]?.slots).toBeNull();
  });

  it('lists the implicit default preset for a style without captions.json', async () => {
    const [style] = await createStyleRegistry([builtIn]).summaries();
    expect(style?.captionPresets).toEqual([{ id: 'default', label: 'Default', isDefault: true }]);
  });

  it('lists every preset of a style that has a set, marking the default', async () => {
    const design = DEFAULT_CAPTION_DESIGN;
    const captions = {
      defaultId: 'a',
      presets: new Map([
        ['a', { label: 'A', design }],
        ['b', { label: 'B', description: 'Bold', design }],
      ]),
    };
    const source: StyleSource = {
      listStyleIds: () => Promise.resolve(['mural']),
      readStyle: (id) => Promise.resolve(ok({ id, template: {}, slotSchema: {}, captions })),
    };
    const [style] = await createStyleRegistry([source]).summaries();
    expect(style?.captionPresets).toEqual([
      { id: 'a', label: 'A', isDefault: true },
      { id: 'b', label: 'B', description: 'Bold', isDefault: false },
    ]);
    expect(implicitPresetSet(design).defaultId).toBe('default');
  });

  it('lists no hook presets for a style without hooks.json', async () => {
    const [style] = await createStyleRegistry([builtIn]).summaries();
    expect(style?.hookPresets).toEqual([]);
  });

  it('lists hook presets with palettes (default first), positions and limits', async () => {
    const preset = {
      label: 'Pills',
      description: 'A pill per line',
      file: 'hooks/pills.json',
      maxLines: 3,
      maxChars: 60,
      lineStepPx: 132,
      defaultMs: 3000,
      minMs: 1500,
      maxMs: 5000,
      captionsDuringHook: 'hide' as const,
      positions: [
        { name: 'upper', y: 520 },
        { name: 'top', y: 330 },
      ],
      defaultPalette: 'lime',
      palettes: { white: { plate: '#FFFFFF' }, lime: { plate: '#C6FF00' } },
    };
    const hooks = {
      defaultPreset: 'pills',
      presets: { pills: preset, box: { ...preset, label: 'Box', description: 'A box' } },
    };
    const source: StyleSource = {
      listStyleIds: () => Promise.resolve(['mural']),
      readStyle: (id) => Promise.resolve(ok({ id, template: {}, slotSchema: {}, hooks })),
    };
    const [style] = await createStyleRegistry([source]).summaries();
    const facts = {
      palettes: ['lime', 'white'],
      positions: ['upper', 'top'],
      positionY: { upper: 520, top: 330 },
      lineStepPx: 132,
      maxChars: 60,
      maxLines: 3,
      defaultMs: 3000,
    };
    expect(style?.hookPresets).toEqual([
      { id: 'pills', label: 'Pills', description: 'A pill per line', ...facts, isDefault: true },
      { id: 'box', label: 'Box', description: 'A box', ...facts, isDefault: false },
    ]);
  });

  it("summarises each preset's second line, and none for a preset without one", async () => {
    const translation = {
      sizePx: 62,
      lineHeight: 1.2,
      gapPx: 12,
      maxLines: 2 as const,
      color: '#FFFFFF',
      uppercase: false,
    };
    const captions = {
      defaultId: 'duo',
      presets: new Map([
        ['duo', { label: 'Duo', design: { ...DEFAULT_CAPTION_DESIGN, translation } }],
        ['solo', { label: 'Solo', design: DEFAULT_CAPTION_DESIGN }],
      ]),
    };
    const source: StyleSource = {
      listStyleIds: () => Promise.resolve(['mural']),
      readStyle: (id) => Promise.resolve(ok({ id, template: {}, slotSchema: {}, captions })),
    };
    const [style] = await createStyleRegistry([source]).summaries();
    expect(style?.captionPresets).toEqual([
      {
        id: 'duo',
        label: 'Duo',
        isDefault: true,
        translation: { sizePx: 62, charsPerLine: 22, maxLines: 2 },
      },
      { id: 'solo', label: 'Solo', isDefault: false },
    ]);
  });
});

describe('builtInBrollTransitions', () => {
  it("lists the built-in B-roll look's transitions, the one a style without broll.json uses", () => {
    expect(builtInBrollTransitions()).toEqual([
      { id: 'none', label: 'None', sound: 'none' },
      { id: 'fade', label: 'Fade', sound: 'none' },
    ]);
  });
});

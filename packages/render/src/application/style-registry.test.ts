import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';
import { implicitPresetSet } from '../domain/caption-presets.js';
import { DEFAULT_CAPTION_DESIGN } from '../domain/caption-paint.js';
import { createStyleRegistry } from './style-registry.js';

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
});

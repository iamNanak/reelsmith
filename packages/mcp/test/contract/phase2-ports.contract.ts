import { describe, expect, it } from 'vitest';
import type { AssetCatalog, VisualCatalog } from '../../src/ports/catalog.port.js';
import type { StyleLearner } from '../../src/ports/style-learner.port.js';
import { SETUP_TIMEOUT_MS } from './timeouts.js';

/** What plan_edit and list_assets rely on from any AssetCatalog. */
export function assetCatalogContract(name: string, make: () => AssetCatalog): void {
  describe(`AssetCatalog contract: ${name}`, () => {
    it('lists the bundled LUTs and sound effects by id with a title', async () => {
      const catalog = make();
      const luts = await catalog.listLuts();
      const sounds = await catalog.listSounds();
      expect(luts.map((lut) => lut.id)).toEqual(expect.arrayContaining(['neutral', 'warm']));
      expect(sounds.map((sound) => sound.id)).toEqual(
        expect.arrayContaining(['whoosh', 'click', 'pop', 'ding']),
      );
      for (const asset of [...luts, ...sounds]) expect(asset.title.length).toBeGreaterThan(0);
    });
  });
}

function visualOf(template: string, layout: string, data: Readonly<Record<string, unknown>>) {
  const anchor = { startWord: 0, endWord: 1 };
  return {
    id: 'v1',
    template,
    anchor,
    layout: layout as 'full-screen',
    data,
    theme: 'style-default',
  };
}

/** What plan_edit and find_visual_moments rely on from any VisualCatalog. */
export function visualCatalogContract(name: string, make: () => VisualCatalog): void {
  describe(`VisualCatalog contract: ${name}`, () => {
    const catalog = make();
    it('lists templates whose example data passes validation', () => {
      const templates = catalog.listTemplates();
      expect(templates.length).toBeGreaterThanOrEqual(8);
      for (const template of templates) {
        const visual = visualOf(template.id, template.layouts[0] ?? '', template.example);
        expect(catalog.validate(visual, '16:9').filter((i) => i.severity === 'error')).toEqual([]);
      }
    });

    it('rejects an unknown template with a did-you-mean', () => {
      const visual = visualOf('stat-countr', 'full-screen', {});
      expect(catalog.validate(visual, '9:16')[0]?.hint).toContain('stat-counter');
    });

    it('finds numbered moments in words, by transcript index', () => {
      const text = 'we went from 100 to 400 customers in a year';
      const words = text.split(' ').map((w, i) => ({
        i: i + 10,
        text: w,
        range: { startMs: i * 300, endMs: i * 300 + 250 },
        filler: false,
        confidence: 1,
      }));
      const moments = catalog.findMoments(words);
      expect(moments.length).toBeGreaterThan(0);
      expect(moments[0]?.startWord).toBeGreaterThanOrEqual(10);
    });
  });
}

export interface StyleLearnerSubject {
  readonly learner: StyleLearner;
  /** Three readable reels. */
  readonly files: readonly string[];
  readonly missing: string;
}

/** What clone_style relies on from any StyleLearner. */
export function styleLearnerContract(
  name: string,
  setup: () => Promise<StyleLearnerSubject>,
): void {
  describe(`StyleLearner contract: ${name}`, () => {
    let s: StyleLearnerSubject;
    it(
      'learns a profile with the given id and name, one summary per reel',
      async () => {
        s = await setup();
        const learned = await s.learner.learn({ files: s.files, name: 'Mine', id: 'mine' });
        if (!learned.ok) throw new Error(JSON.stringify(learned.error));
        expect(learned.value.profile).toMatchObject({ id: 'mine', name: 'Mine', reels: 3 });
        expect(learned.value.reels).toHaveLength(3);
      },
      SETUP_TIMEOUT_MS,
    );

    it('returns issues (not a throw) for a missing file', async () => {
      const files = [...s.files.slice(0, 2), s.missing];
      const learned = await s.learner.learn({ files, name: 'Mine', id: 'mine' });
      const issues = learned.ok ? learned.value.warnings : learned.error;
      expect(issues.some((issue) => issue.path === 'files[2]')).toBe(true);
    });
  });
}

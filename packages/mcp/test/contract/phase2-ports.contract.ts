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

    it('gives every kit sound a category and peak time, and each old id the kit id it plays', async () => {
      const sounds = await make().listSounds();
      const kit = sounds.filter((sound) => sound.aliasOf === undefined);
      expect(kit.map((s) => s.category)).toEqual(
        expect.arrayContaining(['whoosh', 'impact', 'pop']),
      );
      for (const sound of kit) expect(sound.peakAtMs, sound.id).toBeGreaterThanOrEqual(0);
      const whoosh = sounds.find((sound) => sound.id === 'whoosh');
      expect(sounds.some((sound) => sound.id === whoosh?.aliasOf)).toBe(true);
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

/** Five long steps: they fit a full 9:16 frame, but not the part above the captions. */
const longSteps = {
  title: 'Steps',
  steps: [0, 1, 2, 3, 4].map((i) => `Step ${String(i)} cut every long pause now`),
};

async function expectCaptionOverlap(catalog: VisualCatalog, styleId: string): Promise<void> {
  const captionBox = await catalog.captionBox(styleId, '9:16');
  expect(captionBox).toBeDefined();
  if (captionBox === undefined) return;
  const visual = visualOf('steps-list', 'full-screen', longSteps);
  const codes = (frame: Parameters<VisualCatalog['validate']>[1]) =>
    catalog.validate(visual, frame).map((issue) => [issue.code, issue.path]);
  expect(codes({ canvas: '9:16' })).toEqual([]);
  expect(codes({ canvas: '9:16', captionBox })).toEqual([['OUTSIDE_SAFE_AREA', 'data']]);
}

/**
 * What plan_edit and find_visual_moments rely on from any VisualCatalog. `styleId` names a
 * style the catalog knows the caption band of.
 */
export interface VisualCatalogSubject {
  readonly make: () => VisualCatalog;
  readonly styleId: string;
  /** A style with a one-line preset beside a two-line default; absent when bands ignore presets. */
  readonly presets?: { readonly styleId: string; readonly oneLine: string };
}

async function expectPresetBand(
  catalog: VisualCatalog,
  presets: NonNullable<VisualCatalogSubject['presets']>,
): Promise<void> {
  const two = await catalog.captionBox(presets.styleId, '9:16');
  const one = await catalog.captionBox(presets.styleId, '9:16', { preset: presets.oneLine });
  expect(two).toBeDefined();
  expect(one?.height).toBeLessThan(two?.height ?? 0);
}

/** The caption band follows the plan's preset; an unknown one gives the default band. */
function presetBandTests(catalog: VisualCatalog, subject: VisualCatalogSubject): void {
  it('captionBox falls back to the default band for an unknown preset', async () => {
    const unknown = await catalog.captionBox(subject.styleId, '9:16', { preset: 'no-such' });
    expect(unknown).toEqual(await catalog.captionBox(subject.styleId, '9:16'));
  });
  const { presets } = subject;
  if (presets !== undefined) {
    it("captionBox uses the preset's band", () => expectPresetBand(catalog, presets));
  }
}

export function visualCatalogContract(name: string, subject: VisualCatalogSubject): void {
  describe(`VisualCatalog contract: ${name}`, () => {
    const catalog = subject.make();
    it('lists templates whose example data passes validation', () => {
      const templates = catalog.listTemplates();
      expect(templates.length).toBeGreaterThanOrEqual(8);
      for (const template of templates) {
        const visual = visualOf(template.id, template.layouts[0] ?? '', template.example);
        expect(
          catalog.validate(visual, { canvas: '16:9' }).filter((i) => i.severity === 'error'),
        ).toEqual([]);
      }
    });

    it('rejects an unknown template with a did-you-mean', () => {
      const visual = visualOf('stat-countr', 'full-screen', {});
      expect(catalog.validate(visual, { canvas: '9:16' })[0]?.hint).toContain('stat-counter');
    });

    it("flags a visual reaching into the style's caption band as OUTSIDE_SAFE_AREA", () =>
      expectCaptionOverlap(catalog, subject.styleId));

    presetBandTests(catalog, subject);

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

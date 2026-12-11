import { describe, expect, it } from 'vitest';
import * as edit from '../../src/index.js';
import { barePlan, brollPlan, richPlan } from '../fixtures/plans.js';
import { editCommandContract, type EditCommandSubject } from './edit-command.contract.js';

const visual = {
  id: 'viz-new',
  template: 'comparison-bars',
  anchor: { startWord: 3, endWord: 4 },
  layout: 'full-screen' as const,
  data: { labels: ['a', 'b'], values: [1, 2] },
};
const stage = { id: 'stage-1', anchor: { startWord: 2, endWord: 4 } };
const broll = {
  id: 'pic-new',
  path: '/pics/new.png',
  anchor: { startWord: 8, endWord: 9 },
  layout: 'overlay' as const,
};
const move = { id: 'cam-new', range: { startMs: 4000, endMs: 4800 } };
const sfx = { id: 'sfx-new', trackId: 'pop-01', atMs: 4200 };
const music = { id: 'music-2', trackId: 'upbeat-02' };
const translation = {
  lang: 'es',
  segments: [
    { startWord: 0, endWord: 3, text: 'Nadie te dice esto' },
    { startWord: 8, endWord: 9, text: 'Tu primer' },
  ],
};
const translatedPlan = () => {
  const plan = richPlan();
  return { ...plan, captions: { ...plan.captions, translation } };
};

/** One case per command factory, on a plan with and (where it matters) without the field. */
const CASES: Record<string, EditCommandSubject> = {
  addCut: {
    plan: richPlan,
    step: (p) =>
      edit.addCut(p, {
        cut: { id: 'cut-new', range: { startMs: 4000, endMs: 4500 }, reason: 'manual' },
      }),
  },
  removeCut: { plan: richPlan, step: (p) => edit.removeCut(p, { id: 'cut-um' }) },
  retimeCut: {
    plan: richPlan,
    step: (p) => edit.retimeCut(p, { id: 'cut-pause', range: { startMs: 7000, endMs: 7400 } }),
  },
  setCaptionsEnabled: {
    plan: richPlan,
    step: (p) => edit.setCaptionsEnabled(p, { enabled: false }),
  },
  setCaptionPreset: {
    plan: richPlan,
    step: (p) => edit.setCaptionPreset(p, { preset: 'one-line' }),
  },
  setCaptionTweaks: {
    plan: richPlan,
    step: (p) => edit.setCaptionTweaks(p, { tweaks: { sizePx: 80 } }),
  },
  clearCaptionTweaks: {
    plan: () => {
      const plan = richPlan();
      return { ...plan, captions: { ...plan.captions, tweaks: { sizePx: 80 } } };
    },
    step: (p) => edit.clearCaptionTweaks(p),
  },
  setCaptionEmphasis: {
    plan: richPlan,
    step: (p) => edit.setCaptionEmphasis(p, { word: 4, emphasized: true }),
  },
  setCaptionOverride: {
    plan: richPlan,
    step: (p) => edit.setCaptionOverride(p, { word: 11, text: 'hundred' }),
  },
  clearCaptionOverride: { plan: richPlan, step: (p) => edit.clearCaptionOverride(p, { word: 11 }) },
  setCaptionReplace: {
    plan: barePlan,
    step: (p) => edit.setCaptionReplace(p, { from: 'Wicked Club', to: 'Wiki Club' }),
  },
  clearCaptionReplace: {
    plan: richPlan,
    step: (p) => edit.clearCaptionReplace(p, { from: 'WORD3 word4.' }),
  },
  setCaptionTranslations: {
    plan: translatedPlan,
    step: (p) =>
      edit.setCaptionTranslations(p, {
        lang: 'en',
        segments: [{ startWord: 4, endWord: 7, text: 'about running a store' }],
      }),
  },
  setCaptionTranslation: {
    plan: translatedPlan,
    step: (p) => edit.setCaptionTranslation(p, { startWord: 4, endWord: 7, text: 'sobre' }),
  },
  clearCaptionTranslation: {
    plan: translatedPlan,
    step: (p) => edit.clearCaptionTranslation(p, { startWord: 8 }),
  },
  clearCaptionTranslations: {
    plan: translatedPlan,
    step: (p) => edit.clearCaptionTranslations(p),
  },
  setCaptionTranslationShow: {
    plan: translatedPlan,
    step: (p) => edit.setCaptionTranslationShow(p, { show: false }),
  },
  swapStyle: { plan: richPlan, step: (p) => edit.swapStyle(p, { id: 'layercut', slots: {} }) },
  setStyleSlot: {
    plan: barePlan,
    step: (p) => edit.setStyleSlot(p, { slot: 'featured', value: [{ id: 'f-1' }] }),
  },
  clearStyleSlot: { plan: richPlan, step: (p) => edit.clearStyleSlot(p, { slot: 'featured' }) },
  addVisual: { plan: barePlan, step: (p) => edit.addVisual(p, { visual }) },
  removeVisual: { plan: richPlan, step: (p) => edit.removeVisual(p, { id: 'viz-orders' }) },
  updateVisual: {
    plan: richPlan,
    step: (p) => edit.updateVisual(p, { id: 'viz-orders', changes: { data: { value: 250 } } }),
  },
  addBroll: { plan: barePlan, step: (p) => edit.addBroll(p, { broll }) },
  removeBroll: { plan: brollPlan, step: (p) => edit.removeBroll(p, { id: 'pic-1' }) },
  updateBroll: {
    plan: brollPlan,
    step: (p) => edit.updateBroll(p, { id: 'pic-1', changes: { layout: 'fit' } }),
  },
  addStage: { plan: barePlan, step: (p) => edit.addStage(p, { stage }) },
  removeStage: {
    plan: () => ({ ...barePlan(), stages: [stage] }),
    step: (p) => edit.removeStage(p, { id: stage.id }),
  },
  addCameraMove: { plan: barePlan, step: (p) => edit.addCameraMove(p, { move }) },
  removeCameraMove: { plan: richPlan, step: (p) => edit.removeCameraMove(p, { id: 'cam-hook' }) },
  addSfx: { plan: barePlan, step: (p) => edit.addSfx(p, { sfx }) },
  removeSfx: { plan: richPlan, step: (p) => edit.removeSfx(p, { id: 'sfx-whoosh' }) },
  setMusic: { plan: richPlan, step: (p) => edit.setMusic(p, { music }) },
  clearMusic: { plan: richPlan, step: (p) => edit.clearMusic(p) },
  setGrade: { plan: barePlan, step: (p) => edit.setGrade(p, { grade: { lutId: 'cool-02' } }) },
  clearGrade: { plan: richPlan, step: (p) => edit.clearGrade(p) },
  setCanvases: { plan: richPlan, step: (p) => edit.setCanvases(p, { canvases: ['9:16', '1:1'] }) },
  setReframe: { plan: richPlan, step: (p) => edit.setReframe(p, { reframe: 'center' }) },
};

/** Exported functions that are not command factories. */
const NOT_FACTORIES = new Set(['prepareEdit', 'buildComposite', 'compositeCommand', 'EditHistory']);

for (const [name, subject] of Object.entries(CASES)) {
  editCommandContract(name, subject);
}

editCommandContract('addCameraMove on a plan that has moves', {
  plan: richPlan,
  step: (p) => edit.addCameraMove(p, { move }),
});
editCommandContract('addSfx and addVisual on a plan that has them', {
  plan: richPlan,
  step: (p) =>
    edit.buildComposite(p, {
      steps: [(q) => edit.addSfx(q, { sfx }), (q) => edit.addVisual(q, { visual })],
    }),
});
editCommandContract('composite: add a cut, then retime it', {
  plan: richPlan,
  step: (p) =>
    edit.buildComposite(p, {
      description: 'Tightened the middle',
      steps: [
        (q) =>
          edit.addCut(q, {
            cut: { id: 'cut-mid', range: { startMs: 4000, endMs: 4500 }, reason: 'manual' },
          }),
        (q) => edit.retimeCut(q, { id: 'cut-mid', range: { startMs: 4000, endMs: 4800 } }),
        (q) => edit.removeCut(q, { id: 'cut-um' }),
      ],
    }),
});

describe('command coverage', () => {
  it('runs the contract for every exported command factory', () => {
    const factories = Object.entries(edit)
      .filter(([name, value]) => typeof value === 'function' && !NOT_FACTORIES.has(name))
      .map(([name]) => name)
      .sort();
    expect(factories).toEqual(Object.keys(CASES).sort());
  });
});

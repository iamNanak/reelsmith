import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { visualOf } from '../../test/support/frames.js';
import { actionsSlot } from '../domain/steps-slot.js';
import { defineTemplate } from '../domain/template.js';
import { findTemplate, registerTemplate } from '../templates/registry.js';
import { appUiIssues } from '../domain/app-ui.js';
import { validateVisual, visualStepChecks } from './validate-visual.js';
import { visualFrame } from './visual-frame.js';

describe('validateVisual', () => {
  it('suggests the closest template for an unknown one', () => {
    expect(validateVisual(visualOf('comparison-bar', {}))).toEqual([
      expect.objectContaining({
        code: 'UNKNOWN_TEMPLATE',
        path: 'template',
        hint: expect.stringContaining('Did you mean "comparison-bars"?') as string,
      }),
    ]);
  });

  it('rejects a layout the template does not support and names the allowed ones', () => {
    const issues = validateVisual(visualOf('steps-list', { steps: ['a', 'b'] }, 'lower-plate'));
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'LAYOUT_NOT_SUPPORTED',
        path: 'layout',
        hint: 'Use layout "full-screen" or "behind-speaker" or "split" or "face-circle".',
      }),
    ]);
  });

  it('checks readability on the frame it is given', () => {
    const visual = visualOf(
      'stat-counter',
      { value: 1, label: 'a label that is fine on a wide frame' },
      'lower-plate',
    );
    expect(validateVisual(visual, { size: canvasSize('16:9') })).toEqual([]);
    expect(validateVisual(visual).map((i) => i.code)).toContain('TEXT_TOO_LONG');
  });
});

describe('visualFrame', () => {
  const request = {
    theme: { id: 't' },
    size: canvasSize('9:16'),
    atMs: 1500,
    window: { startMs: 1000, endMs: 2000 },
  };

  it('never throws: bad input gives an empty frame', () => {
    expect(visualFrame({ ...request, visual: visualOf('nope', {}) }).items).toEqual([]);
    expect(
      visualFrame({ ...request, visual: visualOf('stat-counter', { value: 'x' }) }).items,
    ).toEqual([]);
    const plate = visualOf('steps-list', { steps: ['a', 'b'] }, 'lower-plate');
    expect(visualFrame({ ...request, visual: plate }).items).toEqual([]);
  });

  it('puts a full-canvas card behind full-screen visuals and nothing behind the speaker', () => {
    const data = { value: 5, label: 'x' };
    const full = visualFrame({ ...request, visual: visualOf('stat-counter', data) });
    expect(full.items[0]).toMatchObject({
      kind: 'rect',
      x: 0,
      y: 0,
      width: 1080,
      height: 1920,
      fill: 'background',
    });
    const behind = visualFrame({
      ...request,
      visual: visualOf('stat-counter', data, 'behind-speaker'),
    });
    expect(behind.items[0]?.kind).toBe('text');
  });
});

describe('visualStepChecks', () => {
  const withSteps = (steps: unknown) => ({
    ...visualOf('stat-counter', { actions: steps }),
    anchor: { startWord: 40, endWord: 52 },
  });

  it('does nothing without data.actions', () => {
    expect(visualStepChecks(withSteps(undefined))).toEqual([]);
  });

  it('ignores steps that do not parse (the slot schema reports those)', () => {
    expect(visualStepChecks(withSteps([{ atWord: 'x' }]))).toEqual([]);
  });

  it('checks steps that parse against the anchor', () => {
    const found = visualStepChecks(withSteps([{ atWord: 57, do: 'reveal' }]));
    expect(found.map((i) => [i.code, i.path])).toEqual([
      ['ACTION_OUTSIDE_ANCHOR', 'data.actions.0'],
    ]);
  });

  it('skips the target check for a template that names no targets', () => {
    expect(visualStepChecks(withSteps([{ atWord: 41, do: 'focus', target: 'nope' }]))).toEqual([]);
  });
});

describe('visualStepChecks: a template that names its action targets', () => {
  // Test-only template: its targets are its items' labels.
  registerTemplate(
    defineTemplate({
      id: 'test-action-targets',
      summary: 'test only',
      layouts: ['full-screen'],
      slots: z.object({ items: z.array(z.string()).min(1), actions: actionsSlot }),
      example: { items: ['a'] },
      actionTargets: (data) => data.items,
      frame: () => [],
    }),
  );
  const board = (data: Record<string, unknown>) => ({
    ...visualOf('test-action-targets', data),
    anchor: { startWord: 40, endWord: 52 },
  });

  it('reports an unknown target and lists the valid ones in the hint', () => {
    const actions = [
      { atWord: 41, do: 'focus', target: 'Rent' },
      { atWord: 42, do: 'win', target: 'Food' },
    ];
    const found = visualStepChecks(board({ items: ['Rent', 'EMI'], actions }));
    expect(found).toEqual([
      expect.objectContaining({
        code: 'ACTION_TARGET_UNKNOWN',
        path: 'data.actions.1',
        hint: 'Use one of: Rent, EMI.',
      }),
    ]);
    expect(validateVisual(board({ items: ['Rent', 'EMI'], actions }))).toContainEqual(
      expect.objectContaining({ code: 'ACTION_TARGET_UNKNOWN' }),
    );
  });

  it('accepts known targets and target-less actions', () => {
    const actions = [
      { atWord: 41, do: 'focus', target: 'Rent' },
      { atWord: 42, do: 'pill', text: 'x' },
    ];
    expect(visualStepChecks(board({ items: ['Rent'], actions }))).toEqual([]);
  });

  it('skips the target check when the data does not parse', () => {
    const actions = [{ atWord: 41, do: 'focus', target: 'Rent' }];
    expect(visualStepChecks(board({ items: [], actions }))).toEqual([]);
  });
});

describe('validateVisual: a template with anchor checks', () => {
  // Test-only template: each item's word must sit inside the anchor.
  registerTemplate(
    defineTemplate({
      id: 'test-anchor-checks',
      summary: 'test only',
      layouts: ['full-screen'],
      slots: z.strictObject({ words: z.array(z.number()) }),
      example: { words: [] },
      anchorChecks: (data, anchor) =>
        data.words
          .filter((word) => word > anchor.endWord)
          .map(() => ({
            severity: 'error' as const,
            code: 'PIECE_OUTSIDE_ANCHOR',
            path: 'data.words',
            message: 'outside',
            hint: 'move it',
          })),
      frame: () => [],
    }),
  );
  const visual = (data: Record<string, unknown>) => visualOf('test-anchor-checks', data);

  it('reports what the hook finds against the anchor', () => {
    expect(validateVisual(visual({ words: [2, 9] })).map((i) => i.code)).toEqual([
      'PIECE_OUTSIDE_ANCHOR',
    ]);
    expect(validateVisual(visual({ words: [2, 5] }))).toEqual([]);
  });

  it('skips the hook when the data does not parse (the slot schema reports it)', () => {
    expect(validateVisual(visual({ words: [9], extra: 1 })).map((i) => i.code)).toEqual([
      'SLOT_INVALID',
    ]);
  });
});

describe('validateVisual: app UI on 9:16', () => {
  const appUi = { top: 0.15 };
  const font = { family: 'Inter', sizePx: 80, weight: 700 };
  // Captions mid-frame push a full-screen card up into the top 15%.
  const captionBox = { x: 0, y: 900, width: 1080, height: 200 };
  const high = visualOf('stat-counter', { value: 5, label: 'x' });
  const underUi = (issues: ReturnType<typeof validateVisual>) =>
    issues.filter((issue) => issue.code === 'VISUAL_UNDER_APP_UI');

  it('warns when full-screen text on the settled frame starts above the 15% line', () => {
    expect(underUi(validateVisual(high, { captionBox, appUi }))).toEqual([
      expect.objectContaining({
        severity: 'warning',
        path: 'layout',
        message: expect.stringMatching(
          /starts at y \d+, above the 15% line \(y 288\).*top bar/u,
        ) as string,
        hint: expect.stringContaining('lower-plate') as string,
      }),
    ]);
  });

  it('stays silent without app UI margins', () => {
    expect(underUi(validateVisual(high, { captionBox }))).toEqual([]);
  });

  it('does not check split or behind-speaker: they sit at the top by design', () => {
    const split = visualOf('stat-counter', { value: 5, label: 'x' }, 'split');
    const behind = visualOf('key-word', { word: 'Hi' }, 'behind-speaker');
    expect(underUi(validateVisual(split, { appUi }))).toEqual([]);
    expect(underUi(validateVisual(behind, { appUi }))).toEqual([]);
  });

  it('does not check the right edge (the like and share column)', () => {
    const wide = visualOf('stat-counter', { value: 3_214_889, label: 'people watched' });
    expect(underUi(validateVisual(wide, { appUi }))).toEqual([]);
  });

  it('keeps a top-card below the top bar on 1080x1920 with the example data', () => {
    for (const id of ['stat-counter', 'short-list', 'key-word', 'progress-ring']) {
      const example = findTemplate(id)?.example ?? {};
      const card = visualOf(id, { ...example }, 'top-card');
      expect(underUi(validateVisual(card, { appUi })), id).toEqual([]);
    }
  });

  it('does not suggest lower-plate to a top-card', () => {
    const [issue] = appUiIssues(
      [{ kind: 'text', text: 'Hi', x: 540, y: 100, font, color: 'text', align: 'center' }],
      { layout: 'top-card', size: canvasSize('9:16'), appUi },
    );
    expect(issue?.hint).not.toContain('lower-plate');
  });

  it('ignores full-bleed media and backdrops', () => {
    const photo = visualOf('photo', { image: '/clips/a.png' });
    const wide = visualOf('photo', { image: '/clips/a.png', frame: 'wide' });
    expect(underUi(validateVisual(photo, { appUi }))).toEqual([]);
    expect(underUi(validateVisual(wide, { appUi }))).toEqual([]);
  });
});

describe('entrance on a split', () => {
  const data = { value: 3, label: 'users' };
  const codes = (visual: ReturnType<typeof visualOf>) =>
    validateVisual(visual).map((issue) => issue.code);

  it('warns that a split never plays an entrance', () => {
    const issues = validateVisual(visualOf('stat-counter', { ...data, entrance: 'pop' }, 'split'));
    expect(issues).toContainEqual({
      severity: 'warning',
      code: 'ENTRANCE_ON_SPLIT',
      path: 'data.entrance',
      message: 'A split cuts in hard, so entrance "pop" never plays.',
      hint: 'Use full-screen or lower-plate to see it, or drop entrance.',
    });
  });

  it('gives only SLOT_INVALID for an unknown entrance on a split', () => {
    const found = codes(visualOf('stat-counter', { ...data, entrance: 'zoom' }, 'split'));
    expect(found).toContain('SLOT_INVALID');
    expect(found).not.toContain('ENTRANCE_ON_SPLIT');
  });

  it('stays quiet on full-screen and when no entrance is set', () => {
    expect(codes(visualOf('stat-counter', { ...data, entrance: 'pop' }))).not.toContain(
      'ENTRANCE_ON_SPLIT',
    );
    expect(codes(visualOf('stat-counter', data, 'split'))).not.toContain('ENTRANCE_ON_SPLIT');
  });
});

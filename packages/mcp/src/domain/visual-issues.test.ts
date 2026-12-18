import type { Analysis, Canvas, EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { movableCaptionIssues, visualImageIssues } from './visual-issues.js';

const visual = {
  id: 'v1',
  template: 'stat-counter',
  anchor: { startWord: 0, endWord: 1 },
  layout: 'lower-plate',
  data: { value: 3 },
  theme: 'style-default',
} as const;

function planOn(canvases: Canvas[], extra: Partial<EditPlan> = {}): EditPlan {
  return {
    canvases,
    captions: { enabled: true },
    visuals: [visual],
    ...extra,
  } as unknown as EditPlan;
}

const tracked = { faces: 'ready' } as Analysis;

describe('movableCaptionIssues', () => {
  it('warns once, naming the canvases where render may move the captions off the face', () => {
    const issues = movableCaptionIssues(planOn(['9:16', '16:9', '1:1']), tracked);
    expect(issues.map((issue) => [issue.severity, issue.code, issue.path])).toEqual([
      ['warning', 'VISUAL_CAPTIONS_MAY_MOVE', 'visuals'],
    ]);
    expect(issues[0]?.message).toContain('16:9, 1:1');
    expect(issues[0]?.message).not.toContain('9:16');
  });

  it('says nothing on 9:16 only, where the captions never move', () => {
    expect(movableCaptionIssues(planOn(['9:16']), tracked)).toEqual([]);
  });

  it('says nothing without a face track, captions or visuals: then the captions stay put', () => {
    expect(movableCaptionIssues(planOn(['16:9']), { faces: 'none' } as Analysis)).toEqual([]);
    expect(movableCaptionIssues(planOn(['16:9']), {} as Analysis)).toEqual([]);
    const silent = planOn(['16:9'], { captions: { enabled: false } } as Partial<EditPlan>);
    expect(movableCaptionIssues(silent, tracked)).toEqual([]);
    expect(movableCaptionIssues(planOn(['16:9'], { visuals: [] }), tracked)).toEqual([]);
  });
});

describe('visualImageIssues', () => {
  it('does not treat icon: and emoji: refs as files', () => {
    const plan = planOn(['9:16'], {
      visuals: [{ ...visual, data: { image: 'icon:rocket', items: [{ image: 'emoji:🔥' }] } }],
    });
    expect(visualImageIssues(plan, new Set())).toEqual([]);
  });

  it('trims a glyph ref before testing it, as the viz picture slot does', () => {
    const plan = planOn(['9:16'], {
      visuals: [{ ...visual, data: { image: ' icon:rocket', items: [{ image: 'emoji:🔥 ' }] } }],
    });
    expect(visualImageIssues(plan, new Set())).toEqual([]);
  });

  it('still flags a relative file path', () => {
    const plan = planOn(['9:16'], {
      visuals: [{ ...visual, data: { image: 'cup.png' } }],
    });
    expect(visualImageIssues(plan, new Set()).map((issue) => issue.code)).toEqual([
      'VISUAL_IMAGE_PATH',
    ]);
  });
});

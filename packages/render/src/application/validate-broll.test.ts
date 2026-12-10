import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ok, type BrollItem, type Canvas, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import type { BrollMediaMap } from '../domain/broll-media.js';
import { parseBrollStyle } from '../domain/broll-style.js';
import type { StyleFiles, StyleSource } from '../ports/style-source.port.js';
import { createValidateBroll } from './validate-broll.js';

const MURAL_BROLL = fileURLToPath(new URL('../../../../styles/mural/broll.json', import.meta.url));
const { plan: fixturePlan, analysis: fixtureAnalysis } = billboardExample();

function muralBroll() {
  const parsed = parseBrollStyle(JSON.parse(readFileSync(MURAL_BROLL, 'utf8')), {
    styleId: 'mural',
  });
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** 'mural' with Mural's broll.json, and 'plain' without one; both on the 9:16 design. */
const styles: StyleSource = {
  listStyleIds: () => Promise.resolve(['mural', 'plain']),
  readStyle: (id) => {
    const files: StyleFiles = { id, template: { w: 1080, h: 1920 }, slotSchema: {} };
    return Promise.resolve(ok(id === 'mural' ? { ...files, broll: muralBroll() } : files));
  },
};

const validate = createValidateBroll({ styles });

function item(id: string, extra: Partial<BrollItem> = {}): BrollItem {
  return {
    id,
    path: `/pics/${id}.jpg`,
    anchor: { startWord: 2, endWord: 4 },
    layout: 'full',
    ...extra,
  };
}

function plan(broll: BrollItem[], options: { style?: string; canvases?: Canvas[] } = {}): EditPlan {
  return {
    ...fixturePlan,
    style: { id: options.style ?? 'mural', slots: {} },
    canvases: options.canvases ?? ['9:16'],
    broll,
  };
}

function picture(id: string, width = 1600, height = 1200): BrollMediaMap {
  return { [id]: { kind: 'image', path: `/pics/${id}.jpg`, width, height } };
}

const codes = (issues: { code: string; path: string }[]) =>
  issues.map((issue) => [issue.code, issue.path]);

describe('validateBroll', () => {
  it('BROLL_STYLE_DEFAULTS once for a style without broll.json', async () => {
    const media = { ...picture('a'), ...picture('b') };
    const issues = await validate(
      plan([item('a'), item('b')], { style: 'plain' }),
      fixtureAnalysis,
      media,
    );
    expect(codes(issues)).toEqual([['BROLL_STYLE_DEFAULTS', 'broll']]);
    expect(issues[0]?.severity).toBe('warning');
    expect(await validate(plan([item('a')]), fixtureAnalysis, picture('a'))).toEqual([]);
    expect(await validate(plan([], { style: 'plain' }), fixtureAnalysis, {})).toEqual([]);
  });

  it('BROLL_TRANSITION_UNKNOWN "slde" → did you mean "slide"', async () => {
    const issues = await validate(
      plan([item('a', { transition: 'slde' }), item('b', { transition: 'slide' })]),
      fixtureAnalysis,
      {},
    );
    expect(codes(issues)).toEqual([['BROLL_TRANSITION_UNKNOWN', 'broll[0].transition']]);
    expect(issues[0]?.severity).toBe('warning');
    expect(issues[0]?.hint).toContain('slide');
    expect(issues[0]?.message).toContain('fade');
  });

  it('BROLL_SPLIT_FALLBACK on 16:9, none on 9:16', async () => {
    const split = [item('a', { layout: 'split-top' })];
    const wide = await validate(plan(split, { canvases: ['9:16', '16:9'] }), fixtureAnalysis, {});
    expect(codes(wide)).toEqual([['BROLL_SPLIT_FALLBACK', 'broll']]);
    expect(wide[0]?.message).toContain('16:9');
    expect(await validate(plan(split), fixtureAnalysis, {})).toEqual([]);
  });

  it('BROLL_LOW_RES for 400×300 full on 9:16; none for 1600×1200', async () => {
    const small = await validate(plan([item('a')]), fixtureAnalysis, picture('a', 400, 300));
    expect(codes(small)).toEqual([['BROLL_LOW_RES', 'broll[0].path']]);
    expect(small[0]?.message).toContain('9:16');
    expect(await validate(plan([item('a')]), fixtureAnalysis, picture('a'))).toEqual([]);
  });

  it('BROLL_IGNORED_FIELD for trimStartMs on an image; BROLL_VIDEO_NOT_YET error for video media', async () => {
    const trimmed = await validate(
      plan([item('a', { trimStartMs: 500 })]),
      fixtureAnalysis,
      picture('a'),
    );
    expect(codes(trimmed)).toEqual([['BROLL_IGNORED_FIELD', 'broll[0].trimStartMs']]);
    const video: BrollMediaMap = {
      a: { kind: 'video', path: '/pics/a.mov', width: 1920, height: 1080, durationMs: 4000 },
    };
    const issues = await validate(plan([item('a')]), fixtureAnalysis, video);
    expect(codes(issues)).toEqual([['BROLL_VIDEO_NOT_YET', 'broll[0].path']]);
    expect(issues[0]?.severity).toBe('error');
    expect(issues[0]?.hint).toBe('Use a picture for now; video B-roll is coming.');
  });
});

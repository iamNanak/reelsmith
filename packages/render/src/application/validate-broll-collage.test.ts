// Collage tiles in validateBroll: video clips beside pictures (ADR 0019, Phase 7 task 8).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildTimeline,
  ok,
  resolveAnchor,
  type BrollItem,
  type Canvas,
  type EditPlan,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { billboardExample } from '../../test/fixtures/billboard-example.js';
import type { BrollMedia, BrollMediaMap } from '../domain/broll-media.js';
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

const FIXTURE = new URL('../../test/fixtures/static-style/billboard-fixture/', import.meta.url);
const fixtureJson = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, FIXTURE), 'utf8'));

/** 'mural' with Mural's broll.json, and 'plain' without one; both on the 9:16 design. */
const styles: StyleSource = {
  listStyleIds: () => Promise.resolve(['mural', 'plain']),
  readStyle: (id) => {
    const files: StyleFiles = {
      id,
      template: fixtureJson('template.json'),
      slotSchema: fixtureJson('slots.schema.json'),
    };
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
    style: { id: options.style ?? 'mural', slots: fixturePlan.style.slots },
    canvases: options.canvases ?? ['9:16'],
    broll,
  };
}

function picture(id: string, width = 2400, height = 1800): BrollMediaMap {
  return { [id]: { kind: 'image', path: `/pics/${id}.jpg`, width, height } };
}

const codes = (issues: { code: string; path: string }[]) =>
  issues.map((issue) => [issue.code, issue.path]);

describe('collage video tiles', () => {
  const range = resolveAnchor(buildTimeline(plan([item('a')]), fixtureAnalysis), {
    startWord: 2,
    endWord: 4,
  });
  const windowMs = (range?.endMs ?? 0) - (range?.startMs ?? 0);
  const collage = (extra: Partial<BrollItem> = {}) => ({
    ...item('a'),
    layout: 'collage' as const,
    extraPaths: ['/pics/b.mov'],
    ...extra,
  });
  const video = (extra: Partial<BrollMedia> = {}): BrollMedia => ({
    kind: 'video',
    path: '/pics/b.mov',
    width: 1920,
    height: 1080,
    durationMs: 10_000,
    ...extra,
  });
  const check = (media: BrollMediaMap, extra: Partial<BrollItem> = {}) =>
    validate(plan([collage(extra)]), fixtureAnalysis, media);

  it('a picture and a video tile together raise nothing (no BROLL_VIDEO_IN_RUN)', async () => {
    expect(await check({ ...picture('a'), 'a#1': video() })).toEqual([]);
  });

  it('checks each video tile against its own on-screen time, at its extraPaths entry', async () => {
    // Tile 2 appears 40% of the window in (two tiles), so it is on screen 60% of the window.
    const tileMs = windowMs - Math.round(0.4 * windowMs);
    const longEnough = await check({ ...picture('a'), 'a#1': video({ durationMs: tileMs }) });
    expect(longEnough).toEqual([]);
    const issues = await check({ ...picture('a'), 'a#1': video({ durationMs: tileMs - 200 }) });
    expect(codes(issues)).toEqual([['BROLL_CLIP_SHORT', 'broll[0].extraPaths[0]']]);
    expect(issues[0]?.message).toContain('B-roll "a" tile 2 is ');
  });

  it('HDR and low resolution are reported per video tile, sized against the tile', async () => {
    const hdr = await check({ ...picture('a'), 'a#1': video({ hdr: true }) });
    expect(codes(hdr)).toEqual([['BROLL_HDR_APPROXIMATE', 'broll[0].extraPaths[0]']]);
    const small = await check({ ...picture('a'), 'a#1': video({ width: 160, height: 120 }) });
    expect(codes(small)).toEqual([['BROLL_LOW_RES', 'broll[0].extraPaths[0]']]);
  });

  it('trimStartMs applies to every video tile and is not "ignored" beside a picture', async () => {
    const issues = await check(
      { ...picture('a'), 'a#1': video({ durationMs: 3000 }) },
      { trimStartMs: 3000 },
    );
    expect(codes(issues)).toEqual([['BROLL_TRIM_PAST_END', 'broll[0].trimStartMs']]);
    expect(issues[0]?.message).toContain('B-roll "a" tile 2 is only 3.0 s long');
  });

  it('trimStartMs on a collage of pictures only is still BROLL_IGNORED_FIELD', async () => {
    const pictures = { ...picture('a'), ...picture('a#1') };
    const issues = await check(pictures, { trimStartMs: 500 });
    expect(codes(issues)).toEqual([['BROLL_IGNORED_FIELD', 'broll[0].trimStartMs']]);
  });
});

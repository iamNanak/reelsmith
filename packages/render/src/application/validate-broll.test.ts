import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildTimeline,
  ok,
  resolveAnchor,
  type BrollItem,
  type Canvas,
  type EditPlan,
  type Sfx,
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

  it('BROLL_IGNORED_FIELD for a transition on a split that splits; none for "none" or a card-only canvas', async () => {
    const faded = [item('a', { layout: 'split-bottom', transition: 'fade' })];
    const issues = await validate(plan(faded), fixtureAnalysis, {});
    expect(codes(issues)).toEqual([['BROLL_IGNORED_FIELD', 'broll[0].transition']]);
    expect(issues[0]?.severity).toBe('warning');
    const none = [item('a', { layout: 'split-top', transition: 'none' })];
    expect(await validate(plan(none), fixtureAnalysis, {})).toEqual([]);
    const wideOnly = await validate(plan(faded, { canvases: ['16:9'] }), fixtureAnalysis, {});
    expect(codes(wideOnly)).toEqual([['BROLL_SPLIT_FALLBACK', 'broll']]);
  });

  it('BROLL_UPSCALED past 1.3x (1600×1200 full on 9:16 is 1.6x); none for a sequence', async () => {
    const mid = await validate(plan([item('a')]), fixtureAnalysis, picture('a', 1600, 1200));
    expect(codes(mid)).toEqual([['BROLL_UPSCALED', 'broll[0].path']]);
    expect(mid[0]?.message).toContain('1.60x');
    const run = { ...item('a'), layout: 'sequence' as const, extraPaths: ['/pics/b.jpg'] };
    const media = { ...picture('a', 1600, 1200), ...picture('a#1', 1600, 1200) };
    expect(await validate(plan([run]), fixtureAnalysis, media)).toEqual([]);
  });

  it('BROLL_VIDEO_IN_RUN for a video clip anywhere in a run; a lone clip is fine', async () => {
    const run = { ...item('a'), layout: 'sequence' as const, extraPaths: ['/pics/b.mov'] };
    const video = (path: string) => ({ kind: 'video' as const, path, width: 1920, height: 1080 });
    const lateClip = { ...picture('a'), 'a#1': video('/pics/b.mov') };
    const late = await validate(plan([run]), fixtureAnalysis, lateClip);
    expect(codes(late)).toEqual([['BROLL_VIDEO_IN_RUN', 'broll[0].extraPaths[0]']]);
    expect(late[0]?.severity).toBe('error');
    const firstClip = { a: video('/pics/a.mov'), ...picture('a#1') };
    const first = await validate(plan([run]), fixtureAnalysis, firstClip);
    expect(codes(first).filter(([code]) => code === 'BROLL_VIDEO_IN_RUN')).toEqual([
      ['BROLL_VIDEO_IN_RUN', 'broll[0].path'],
    ]);
  });

  it('BROLL_VIDEO_IN_RUN keeps its run text, word for word, for split-top and sequence', async () => {
    const video = { kind: 'video' as const, path: '/pics/b.mov', width: 1920, height: 1080 };
    for (const layout of ['split-top', 'sequence'] as const) {
      const run = { ...item('a'), layout, extraPaths: ['/pics/b.mov'] };
      const issues = await validate(plan([run]), fixtureAnalysis, {
        ...picture('a'),
        'a#1': video,
      });
      expect(issues.find((issue) => issue.code === 'BROLL_VIDEO_IN_RUN')).toEqual({
        severity: 'error',
        code: 'BROLL_VIDEO_IN_RUN',
        path: 'broll[0].extraPaths[0]',
        message:
          'B-roll "a" picture 2 is a video clip; pictures that take turns (extraPaths) must all be still pictures.',
        hint: 'Use a still from the clip, or give the clip its own B-roll item without extraPaths.',
      });
    }
  });

  it('a collage picture is sized against its tile, not the frame (no BROLL_UPSCALED)', async () => {
    const collage = { ...item('a'), layout: 'collage' as const, extraPaths: ['/pics/b.jpg'] };
    const media = { ...picture('a', 1600, 1200), ...picture('a#1', 1600, 1200) };
    expect(await validate(plan([collage]), fixtureAnalysis, media)).toEqual([]);
  });

  it('BROLL_LOW_RES for 400×300 full on 9:16; none for 2400×1800', async () => {
    const small = await validate(plan([item('a')]), fixtureAnalysis, picture('a', 400, 300));
    expect(codes(small)).toEqual([['BROLL_LOW_RES', 'broll[0].path']]);
    expect(small[0]?.message).toContain('9:16');
    expect(await validate(plan([item('a')]), fixtureAnalysis, picture('a'))).toEqual([]);
  });

  it('BROLL_IGNORED_FIELD for trimStartMs on an image', async () => {
    const trimmed = await validate(
      plan([item('a', { trimStartMs: 500 })]),
      fixtureAnalysis,
      picture('a'),
    );
    expect(codes(trimmed)).toEqual([['BROLL_IGNORED_FIELD', 'broll[0].trimStartMs']]);
    expect(trimmed[0]?.message).toContain('is a picture, so trimStartMs is ignored');
  });

  describe('video clips', () => {
    const range = resolveAnchor(buildTimeline(plan([item('a')]), fixtureAnalysis), {
      startWord: 2,
      endWord: 4,
    });
    const windowMs = (range?.endMs ?? 0) - (range?.startMs ?? 0);
    const seconds = (ms: number) => (ms / 1000).toFixed(1);
    const clip = (extra: Partial<BrollMedia>): BrollMediaMap => ({
      a: { kind: 'video', path: '/pics/a.mov', width: 1080, height: 1920, ...extra },
    });
    const run = (extra: Partial<BrollMedia>, item1: Partial<BrollItem> = {}) =>
      validate(plan([item('a', item1)]), fixtureAnalysis, clip(extra));

    it('a clip as long as the words raises nothing', async () => {
      expect(await run({ durationMs: windowMs })).toEqual([]);
    });

    it('BROLL_TRIM_PAST_END error when the trim is at or past the end', async () => {
      const issues = await run({ durationMs: 3000 }, { trimStartMs: 3000 });
      expect(codes(issues)).toEqual([['BROLL_TRIM_PAST_END', 'broll[0].trimStartMs']]);
      expect(issues[0]?.severity).toBe('error');
      expect(issues[0]?.message).toContain('3.0 s');
    });

    it('BROLL_TRIM_PAST_END when less than one clip frame is left after the trim (I1)', async () => {
      const fps = { num: 30, den: 1 };
      const issues = await run({ durationMs: 2000, fps }, { trimStartMs: 1990 });
      expect(codes(issues)).toEqual([['BROLL_TRIM_PAST_END', 'broll[0].trimStartMs']]);
      expect(issues[0]?.message).toContain('2.0 s');
    });

    it('two frames left after the trim is only BROLL_CLIP_SHORT (I1)', async () => {
      const fps = { num: 30, den: 1 };
      const issues = await run({ durationMs: 2000, fps }, { trimStartMs: 1950 });
      expect(codes(issues)).toEqual([['BROLL_CLIP_SHORT', 'broll[0].path']]);
    });

    it('an unknown frame rate counts one frame as 100 ms (I1)', async () => {
      const issues = await run({ durationMs: 2000 }, { trimStartMs: 1950 });
      expect(codes(issues)).toEqual([['BROLL_TRIM_PAST_END', 'broll[0].trimStartMs']]);
    });

    it('BROLL_CLIP_SHORT warning when the clip is shorter than its words', async () => {
      const short = Math.round(windowMs / 2);
      const issues = await run({ durationMs: short });
      expect(codes(issues)).toEqual([['BROLL_CLIP_SHORT', 'broll[0].path']]);
      expect(issues[0]?.severity).toBe('warning');
      expect(issues[0]?.message).toContain(
        `is ${seconds(short)} s after the trim but its words last ${seconds(windowMs)} s; its last frame is held.`,
      );
    });

    it('BROLL_CLIP_SHORT counts the trim off the clip length', async () => {
      const issues = await run({ durationMs: windowMs + 1000 }, { trimStartMs: 1500 });
      expect(codes(issues)).toEqual([['BROLL_CLIP_SHORT', 'broll[0].path']]);
      expect(issues[0]?.message).toContain(`${seconds(windowMs - 500)} s after the trim`);
    });

    it('a short animated picture loops, so no BROLL_CLIP_SHORT', async () => {
      expect(await run({ durationMs: 1000, animated: true })).toEqual([]);
    });

    it('BROLL_IGNORED_FIELD for trimStartMs on an animated picture', async () => {
      const issues = await run({ durationMs: 1000, animated: true }, { trimStartMs: 200 });
      expect(codes(issues)).toEqual([['BROLL_IGNORED_FIELD', 'broll[0].trimStartMs']]);
      expect(issues[0]?.message).toContain(
        'is an animated picture that loops, so trimStartMs is ignored.',
      );
    });

    it('BROLL_HDR_APPROXIMATE warning for an HDR clip', async () => {
      const issues = await run({ durationMs: windowMs, hdr: true });
      expect(codes(issues)).toEqual([['BROLL_HDR_APPROXIMATE', 'broll[0].path']]);
      expect(issues[0]?.severity).toBe('warning');
      expect(issues[0]?.hint).toBe('Export the clip as SDR (H.264) for exact colours.');
    });

    it('BROLL_LOW_RES still fires for a small clip', async () => {
      const issues = await run({ durationMs: windowMs, width: 400, height: 300 });
      expect(codes(issues)).toEqual([['BROLL_LOW_RES', 'broll[0].path']]);
    });
  });

  it('BROLL_SOUND_STACKED when a plan sfx is 250 ms from the whoosh; none at 400 ms', async () => {
    const slide = [item('a', { transition: 'slide' })];
    const word = buildTimeline(plan(slide), fixtureAnalysis).words.find((w) => w.i === 2);
    const start = word?.source.startMs ?? 0;
    const sfxAt = (atMs: number): Sfx => ({ id: 'hit', trackId: 'pop', atMs, gainDb: -6 });
    const withSfx = (atMs: number): EditPlan => {
      const p = plan(slide);
      return { ...p, audio: { ...p.audio, sfx: [sfxAt(atMs)] } };
    };
    // the whoosh sits 120 ms before the entry
    const near = await validate(withSfx(start - 120 + 250), fixtureAnalysis, {});
    expect(codes(near)).toEqual([['BROLL_SOUND_STACKED', 'broll[0].sound']]);
    expect(near[0]?.severity).toBe('warning');
    expect(await validate(withSfx(start - 120 + 400), fixtureAnalysis, {})).toEqual([]);
  });

  it('BROLL_SOUND_STACKED points at the right item when ids clash', async () => {
    const prefix = 'y'.repeat(40);
    const slide = (id: string, startWord: number) =>
      item(id, { transition: 'slide', anchor: { startWord, endWord: startWord + 1 } });
    const p = plan([slide(`${prefix}a`, 2), slide(`${prefix}b`, 5)]);
    const timeline = buildTimeline(p, fixtureAnalysis);
    const start = timeline.words.find((w) => w.i === 5)?.source.startMs ?? 0;
    const sfx: Sfx = { id: 'broll-a', trackId: 'pop', atMs: start - 120, gainDb: -6 };
    const issues = await validate({ ...p, audio: { ...p.audio, sfx: [sfx] } }, fixtureAnalysis, {});
    expect(codes(issues)).toEqual([['BROLL_SOUND_STACKED', 'broll[1].sound']]);
  });
});

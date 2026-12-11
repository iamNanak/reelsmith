import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { engineError, err, ok } from '@reelsmith/schema';
import { createFakeShotScanner } from '../../src/adapters/fakes/fake-shot-scanner.adapter.js';
import type { LoudnessScanner } from '../../src/ports/clip-signals.port.js';
import type { ShotScanner } from '../../src/ports/shot-scanner.port.js';
import { longTalkAnalyzer } from '../clip-analysis.js';
import { startHarness, untilDone, type Harness, type HarnessOptions } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

async function analysed(options: HarnessOptions = {}): Promise<string> {
  h = await startHarness({
    ...options,
    overrides: { analyzer: await longTalkAnalyzer(), ...options.overrides },
  });
  const clipPath = await h.clip('podcast.mov');
  let analyzed = await h.call('analyze', { clipPath });
  if (analyzed.structured['analysisId'] === undefined) {
    await untilDone(h, analyzed.structured['jobId']);
    analyzed = await h.call('analyze', { clipPath });
  }
  return String(analyzed.structured['analysisId']);
}

interface ClipOut {
  id: string;
  startMs: number;
  endMs: number;
  score: number;
  shots: number[];
  title?: string;
  agentRank?: number;
}

const clipsOf = (out: { structured: Record<string, unknown> }) =>
  out.structured['clips'] as ClipOut[];

describe('find_clips', () => {
  it('lists ranked, non-overlapping clips with graded scores and shots', async () => {
    const analysisId = await analysed();
    const found = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 3 });
    expect(found.isError).toBe(false);
    const clips = clipsOf(found);
    expect(clips.length).toBeGreaterThan(0);
    expect(clips.length).toBeLessThanOrEqual(3);
    expect(found.text).toContain(`analysisId: ${analysisId}`);
    expect(found.text).toMatch(/Hook A-?: question, number/u);
    expect(found.text).toContain('Trend —: not scored: no local trend signal');
    expect(found.text).toMatch(/next: call clip_frames/u);
    expect(found.structured['shotCount']).toBeGreaterThan(1);
    expect(clips[0]?.shots.length).toBeGreaterThan(0);
    expect(found.text).toMatch(/Energy [A-F][+-]?: voice /u);
    expect(found.text).toMatch(/Visual [A-F][+-]?: .*faces unknown/u);
    expect(found.text).toContain('visual: faces unknown (this analysis has no face track).');
    const sorted = [...clips].sort((a, b) => a.startMs - b.startMs);
    sorted.slice(1).forEach((clip, i) => {
      expect(clip.startMs).toBeGreaterThanOrEqual(sorted[i]?.endMs ?? 0);
    });
  });

  it('follows the prompt topic', async () => {
    const analysisId = await analysed();
    const found = await h.call('find_clips', {
      analysisId,
      prompt: 'give me clips about shipping',
      length: '30-60s',
    });
    expect(found.text).toContain('topic words: ship');
    expect(found.structured['keywords']).toEqual(['ship']);
    expect(found.text).toContain('Shipping costs');
  });

  it('says ANALYSIS_NOT_FOUND for an unknown id', async () => {
    h = await startHarness();
    const found = await h.call('find_clips', { analysisId: 'an-nope' });
    expect(found.isError).toBe(true);
    expect(found.text).toContain('ANALYSIS_NOT_FOUND');
  });

  it('runs a slow shot scan as a job, then answers instantly', async () => {
    const inner = createFakeShotScanner();
    let calls = 0;
    const slow: ShotScanner = {
      scan: async (req) => {
        calls += 1;
        if (calls === 1) await new Promise((resolve) => setTimeout(resolve, 200));
        return inner.scan(req);
      },
    };
    const analysisId = await analysed({ waitMs: 20, overrides: { shotScanner: slow } });
    const first = await h.call('find_clips', { analysisId });
    expect(first.structured['kind']).toBe('shots');
    expect(String(first.structured['jobId'])).toMatch(/^hj-/u);
    const done = await untilDone(h, first.structured['jobId']);
    expect(done.text).toContain('next: call find_clips again');
    const again = await h.call('find_clips', { analysisId });
    expect(clipsOf(again).length).toBeGreaterThan(0);
  });

  it('leaves Energy unscored, not assumed good, when loudness cannot be measured', async () => {
    const failing: LoudnessScanner = {
      scan: () => Promise.resolve(err(engineError('INPUT_CORRUPT', 'no audio stream'))),
    };
    const analysisId = await analysed({ overrides: { loudness: failing } });
    const found = await h.call('find_clips', { analysisId });
    expect(found.text).toContain('Energy —: not scored: no audio loudness for this source');
    expect(found.text).toContain('energy: not scored (no audio stream)');
  });

  it('still finds clips from the words when the shot scan fails', async () => {
    const failing: ShotScanner = {
      scan: () =>
        Promise.resolve({
          ok: false,
          error: { code: 'INPUT_CORRUPT', message: 'bad video' },
        }),
    };
    const analysisId = await analysed({ overrides: { shotScanner: failing } });
    const found = await h.call('find_clips', { analysisId });
    expect(found.isError).toBe(false);
    expect(found.text).toContain('scenes: the shot scan failed (INPUT_CORRUPT: bad video)');
    expect(clipsOf(found)[0]?.shots).toEqual([]);
  });
});

describe('clip_frames, update_clips and clip_copy', () => {
  it('shows keyframes, saves notes and keeps them when clips are found again', async () => {
    const analysisId = await analysed();
    const found = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 2 });
    const [best] = clipsOf(found);
    const clipId = best?.id ?? '';
    const frames = await h.call('clip_frames', { analysisId, clipId });
    expect(frames.isError).toBe(false);
    expect(frames.images.length).toBeGreaterThan(0);
    const times = frames.structured['frames'] as { atMs: number }[];
    const atMs = times[0]?.atMs ?? 0;
    expect(frames.text).toContain('next: describe each frame');
    const updated = await h.call('update_clips', {
      analysisId,
      clips: [
        {
          clipId,
          title: '9 in 10 stores fail in year one',
          hashtags: ['Retail', '#small business'],
          scenes: [{ atMs, note: 'a man at a desk' }],
          rank: 1,
        },
      ],
    });
    expect(updated.isError).toBe(false);
    expect(updated.text).toContain('title: 9 in 10 stores fail in year one');
    expect(updated.text).toContain('hashtags: #retail #smallbusiness');
    expect(updated.text).toContain('a man at a desk');
    const again = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 2 });
    expect(clipsOf(again).find((c) => c.id === clipId)?.title).toBe(
      '9 in 10 stores fail in year one',
    );
    const seen = await h.call('clip_frames', { analysisId, clipId });
    expect(seen.text).toContain('a man at a desk');
  });

  it('rejects unknown clip ids and saves nothing', async () => {
    const analysisId = await analysed();
    const none = await h.call('update_clips', { analysisId, clips: [{ clipId: 'c1-2', rank: 1 }] });
    expect(none.text).toContain('CLIPS_NOT_FOUND');
    await h.call('find_clips', { analysisId });
    const unknown = await h.call('update_clips', {
      analysisId,
      clips: [{ clipId: 'c9-9', rank: 1 }],
    });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain('CLIP_ID_UNKNOWN');
    const frames = await h.call('clip_frames', { analysisId, clipId: 'c9-9' });
    expect(frames.text).toContain('CLIP_ID_UNKNOWN');
  });

  it('gives the agent a copy prompt with every clip and its words', async () => {
    const analysisId = await analysed();
    await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 2 });
    const prompt = await h.client.getPrompt({ name: 'clip_copy', arguments: { analysisId } });
    const text = (prompt.messages[0]?.content as { text: string }).text;
    expect(text).toContain('at most 60 characters');
    expect(text).toContain('Why do 9 of 10 new stores fail');
    expect(text).toContain('update_clips');
  });
});

describe('clip_to_plan', () => {
  it('makes a checked plan that cuts everything outside the clip, with the title as hook card', async () => {
    const analysisId = await analysed();
    const found = await h.call('find_clips', { analysisId, length: '30-60s', maxClips: 1 });
    const clip = clipsOf(found)[0];
    const clipId = clip?.id ?? '';
    const planned = await h.call('clip_to_plan', {
      analysisId,
      clipId,
      title: '9 in 10 stores fail',
      canvases: ['9:16', '1:1'],
    });
    expect(planned.isError).toBe(false);
    expect(planned.text).toContain('hook card: "9 in 10 stores fail"');
    expect(planned.text).toMatch(/cover: made after render, keyframe at/u);
    expect(planned.text).toContain('next: call render with this planId.');
    const planId = String(planned.structured['planId']);
    const rendered = await untilDone(h, (await h.call('render', { planId })).structured['jobId']);
    expect(rendered.structured['state']).toBe('succeeded');
    const coverPath = String(rendered.structured['coverPath']);
    expect(coverPath.endsWith(`podcast ${clipId} cover.jpg`)).toBe(true);
    expect(String(rendered.structured['outputPath']).endsWith(`podcast ${clipId}.mp4`)).toBe(true);
    expect(existsSync(coverPath)).toBe(true);
    expect(rendered.text).toContain(`cover: ${coverPath}`);
  });

  it('says CLIP_ID_UNKNOWN and TITLE_TOO_LONG with hints', async () => {
    const analysisId = await analysed();
    const unknown = await h.call('clip_to_plan', { analysisId, clipId: 'c1-2' });
    expect(unknown.text).toContain('CLIP_ID_UNKNOWN');
    expect(unknown.text).toContain('Call find_clips first.');
    const found = await h.call('find_clips', { analysisId });
    const clipId = clipsOf(found)[0]?.id ?? '';
    await h.call('update_clips', {
      analysisId,
      clips: [
        { clipId, title: 'A very long title that goes on and on well past the sixty characters' },
      ],
    });
    const long = await h.call('clip_to_plan', { analysisId, clipId });
    expect(long.text).toContain('TITLE_TOO_LONG');
    const noHook = await h.call('clip_to_plan', { analysisId, clipId, hook: false, cover: false });
    expect(noHook.isError).toBe(false);
    expect(noHook.text).toContain('cover: off');
  });

  it('a scan result with no keyframes in the clip still gives a cover time', async () => {
    const empty: ShotScanner = { scan: () => Promise.resolve(ok([])) };
    const analysisId = await analysed({ overrides: { shotScanner: empty } });
    const found = await h.call('find_clips', { analysisId, maxClips: 1 });
    const clip = clipsOf(found)[0];
    const planned = await h.call('clip_to_plan', { analysisId, clipId: clip?.id ?? '' });
    const cover = planned.structured['cover'] as { keyframeMs: number };
    expect(cover.keyframeMs).toBe(Math.round(((clip?.startMs ?? 0) + (clip?.endMs ?? 0)) / 2));
  });
});

describe('covers', () => {
  it('a cover that cannot be made is a warning; the reel still renders', async () => {
    const analysisId = await analysed({
      overrides: {
        grabber: {
          grab: () =>
            Promise.resolve({ ok: false, error: { code: 'GRAB_TOO_LARGE', message: 'too big' } }),
        },
      },
    });
    const found = await h.call('find_clips', { analysisId, maxClips: 1 });
    const clipId = clipsOf(found)[0]?.id ?? '';
    const planned = await h.call('clip_to_plan', { analysisId, clipId, title: 'A title' });
    const planId = String(planned.structured['planId']);
    const rendered = await untilDone(h, (await h.call('render', { planId })).structured['jobId']);
    expect(rendered.structured['state']).toBe('succeeded');
    expect(rendered.structured['coverPath']).toBeUndefined();
    expect(rendered.text).toContain('COVER_FAILED');
  });
});

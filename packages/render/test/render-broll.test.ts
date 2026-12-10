// B-roll pictures in the render job (decision 0014), on fake pixels: the fixture style with a
// test-only copy of Mural's broll.json, and a fake decoder whose pictures are one solid colour.
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  engineError,
  err,
  type BrollItem,
  type Canvas,
  type EditPlan,
  type RenderReport,
} from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrollMediaMap } from '../src/domain/broll-media.js';
import { createFakeImageDecoder, type FakeImageDecoder } from './fakes/fake-image-decoder.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job, STYLES_DIR } from './render-harness.js';

const MURAL_BROLL = fileURLToPath(new URL('../../../styles/mural/broll.json', import.meta.url));
/** Mural's stand-in look, as used here: card dim 0.55, fit darken 0.35, white 8 px frame. */
const DIM = 0.55;
const DARKEN = 0.35;

/** Blue 250: the synthetic footage only has blue 0, 60, 120 or 180, so it never matches. */
const PICTURE = [20, 200, 250, 255] as const;
const PATH = '/pictures/shop.png';
const MEDIA: BrollMediaMap = { shop: { kind: 'image', path: PATH, width: 1000, height: 1000 } };
/** 1500 ms at 30 fps: inside words 1..7 ("tells … store."), no transition ('none'). */
const AT = 45;

/**
 * The no-B-roll fixture plan on the fake harness, frames 0..AT, hashed before this task
 * (main's render job at c0e7e6a, re-pinned when smart captions came on by default): a plan
 * without broll must keep these exact frames.
 */
const NO_BROLL_RUN = 'f63ca687d31a93eacf089c30ab681cdb8d6d382f7109cfc31d0f1dce5021ba3d';

let stylesDir = '';

beforeAll(() => {
  stylesDir = mkdtempSync(join(tmpdir(), 'reelsmith-broll-'));
  cpSync(join(STYLES_DIR, 'billboard-fixture'), join(stylesDir, 'billboard-fixture'), {
    recursive: true,
  });
  cpSync(MURAL_BROLL, join(stylesDir, 'billboard-fixture', 'broll.json'));
});

afterAll(() => {
  rmSync(stylesDir, { recursive: true, force: true });
});

function withBroll(layout: BrollItem['layout'], canvases: Canvas[] = ['9:16']): EditPlan {
  const item: BrollItem = {
    id: 'shop',
    path: PATH,
    anchor: { startWord: 1, endWord: 7 },
    layout,
    transition: 'none',
  };
  return { ...fixturePlan, canvases, broll: [item] };
}

interface Run {
  readonly frame: Uint8Array;
  readonly hashes: readonly string[];
  readonly report: RenderReport;
  readonly decoder: FakeImageDecoder;
  readonly size: { width: number; height: number };
}

async function render(
  plan: EditPlan,
  options: { canvas?: Canvas; broll?: BrollMediaMap; dir?: string } = {},
): Promise<Run> {
  const decoder = createFakeImageDecoder(
    { [PATH]: { width: 1000, height: 1000 } },
    {
      colour: PICTURE,
    },
  );
  const harness = fakeHarness({ imageDecoder: decoder }, options.dir ?? stylesDir);
  const size =
    options.canvas === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
  const sink = recordingSink();
  const result = await job(harness)({
    plan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount: AT + 1, size }),
    sink,
    ...(options.canvas === undefined ? {} : { canvas: options.canvas }),
    ...(options.broll === undefined ? {} : { broll: options.broll }),
  });
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  const frame = sink.last.frame;
  if (frame === undefined) throw new Error('no frame');
  return { frame, hashes: sink.hashes, report: result.value, decoder, size };
}

const pixel = (run: Run, x: number, y: number) => {
  const at = (y * run.size.width + x) * 4;
  return [...run.frame.subarray(at, at + 4)];
};

const isPicture = (rgba: readonly number[]) =>
  rgba[0] === PICTURE[0] && rgba[1] === PICTURE[1] && rgba[2] === PICTURE[2];

/** The box around every picture-coloured pixel. */
function pictureBox(run: Run) {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let y = 0; y < run.size.height; y += 1) {
    for (let x = 0; x < run.size.width; x += 1) {
      if (!isPicture(pixel(run, x, y))) continue;
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x);
      box.bottom = Math.max(box.bottom, y);
    }
  }
  return box;
}

/** The synthetic footage's own pixel (fake-frames.ts) for output frame `index`. */
function footage(
  index: number,
  at: { x: number; y: number; size?: { width: number; height: number } },
) {
  const { x, y, size = { width: 1080, height: 1920 } } = at;
  const k = index % 4;
  return [Math.floor((x * 255) / size.width), Math.floor((y * 255) / size.height), (k * 60) % 256];
}

const near = (got: readonly number[], want: readonly number[], tolerance = 2) =>
  want.every((value, i) => Math.abs((got[i] ?? -999) - value) <= tolerance);

const codes = (run: Run) => run.report.issues.map((issue) => issue.code);

const runHash = (hashes: readonly string[]) =>
  createHash('sha256').update(hashes.join('')).digest('hex');

describe('render job: B-roll pictures', { timeout: 300_000 }, () => {
  it('full: mid-window pixel is the picture colour; captions still drawn on top', async () => {
    const run = await render(withBroll('full'), { broll: MEDIA });
    expect(isPicture(pixel(run, 540, 400))).toBe(true);
    // The captions draw last, in the lower part of the frame, over the picture.
    let covered = 0;
    for (let y = 960; y < 1920; y += 2) {
      for (let x = 0; x < 1080; x += 2) if (!isPicture(pixel(run, x, y))) covered += 1;
    }
    expect(covered).toBeGreaterThan(0);
    expect(run.decoder.decodes).toHaveLength(1);
  });

  it('fit: centre is the picture, top rows are the darker backdrop', async () => {
    const run = await render(withBroll('fit'), { broll: MEDIA });
    expect(isPicture(pixel(run, 540, 960))).toBe(true);
    const dark = PICTURE.slice(0, 3).map((value) => Math.round(value * (1 - DARKEN)));
    expect(pixel(run, 540, 20)).toEqual([...dark, 255]);
    expect(run.decoder.backdrops).toHaveLength(1);
  });

  it('card: outside the card the footage is dimmed by ≈ dimOpacity; card border white', async () => {
    const plain = await render(fixturePlan);
    const run = await render(withBroll('card'), { broll: MEDIA });
    const dimmed = pixel(plain, 5, 900)
      .slice(0, 3)
      .map((value) => value * (1 - DIM));
    expect(near(pixel(run, 5, 900), dimmed)).toBe(true);
    const box = pictureBox(run);
    expect(box.left).toBeGreaterThan(5);
    const middle = Math.round((box.top + box.bottom) / 2);
    expect(pixel(run, box.left - 1, middle)).toEqual([255, 255, 255, 255]);
    expect(pixel(run, box.right + 1, middle)).toEqual([255, 255, 255, 255]);
  });

  it('overlay: picture inside the upper-right box; rest is footage', async () => {
    const plain = await render(fixturePlan);
    const run = await render(withBroll('overlay'), { broll: MEDIA });
    const box = pictureBox(run);
    expect((box.left + box.right) / 2).toBeGreaterThan(540);
    expect((box.top + box.bottom) / 2).toBeLessThan(960);
    let differs = 0;
    for (let y = 0; y < 1920; y += 1) {
      for (let x = 0; x < 1080; x += 1) {
        const inside = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
        if (!inside && pixel(run, x, y).join() !== pixel(plain, x, y).join()) differs += 1;
      }
    }
    expect(differs).toBe(0);
  });

  it('split-top on 9:16: top half picture, bottom half footage band', async () => {
    const run = await render(withBroll('split-top'), { broll: MEDIA });
    expect(isPicture(pixel(run, 5, 100))).toBe(true);
    const bottom = pixel(run, 5, 1850);
    expect(isPicture(bottom)).toBe(false);
    expect(bottom[3]).toBe(255);
    expect(codes(run)).not.toContain('BROLL_SPLIT_FALLBACK');
  });

  it('split-top on 16:9 falls back to the card, with a warning', async () => {
    const size = { width: 1920, height: 1080 };
    const run = await render(withBroll('split-top', ['9:16', '16:9']), {
      broll: MEDIA,
      canvas: '16:9',
    });
    expect(codes(run)).toContain('BROLL_SPLIT_FALLBACK');
    expect(isPicture(pixel(run, 960, 400))).toBe(true);
    // Dimmed footage at the left edge: under half the footage's own red and green.
    const own = footage(AT, { x: 5, y: 540, size });
    const got = pixel(run, 5, 540);
    expect(got[1]).toBeLessThan((own[1] ?? 0) * 0.5);
  });

  it('cutout: masked speaker pixels over the picture (fake frames with alpha)', async () => {
    const run = await render(withBroll('cutout'), { broll: MEDIA });
    // The corner is outside the person mask: the picture shows.
    expect(isPicture(pixel(run, 5, 5))).toBe(true);
    // The mask's centre (fake-frames.ts: y = 0.52·H + k·20) is the speaker, fully opaque.
    const cy = Math.round(1920 * 0.52 + (AT % 4) * 20);
    expect(near(pixel(run, 540, cy), footage(AT, { x: 540, y: cy }), 1)).toBe(true);
  });

  it('report: back cue events are cut while covering B-roll is on (CUE_IN_SPLIT)', async () => {
    const shown = (run: Run) =>
      run.report.cueEvents.filter((event) => event.startMs <= 2000 && event.endMs > 2000);
    const plain = await render(fixturePlan);
    expect(shown(plain).length).toBeGreaterThan(0);
    const run = await render(withBroll('full'), { broll: MEDIA });
    expect(shown(run)).toEqual([]);
    expect(codes(run)).toContain('CUE_IN_SPLIT');
    expect(codes(plain)).not.toContain('CUE_IN_SPLIT');
  });

  it('same plan twice → identical frames (determinism)', async () => {
    const first = await render(withBroll('card'), { broll: MEDIA });
    const second = await render(withBroll('card'), { broll: MEDIA });
    expect(runHash(second.hashes)).toBe(runHash(first.hashes));
  });

  it('plan without broll: frames identical to a run with RenderRequest.broll undefined, and no decoder call', async () => {
    const without = await render(fixturePlan);
    const withMedia = await render(fixturePlan, { broll: MEDIA });
    expect(runHash(withMedia.hashes)).toBe(runHash(without.hashes));
    expect(runHash(without.hashes)).toBe(NO_BROLL_RUN);
    expect(withMedia.decoder.decodes).toEqual([]);
    expect(withMedia.decoder.backdrops).toEqual([]);
    expect(without.decoder.decodes).toEqual([]);
  });

  it('missing media for a broll id → BROLL_MEDIA_MISSING, sink aborted', async () => {
    const harness = fakeHarness({ imageDecoder: createFakeImageDecoder() }, stylesDir);
    const sink = recordingSink();
    const result = await job(harness)({
      plan: withBroll('full'),
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 2 }),
      sink,
      broll: {},
    });
    expect(result.ok ? 'ok' : result.error.code).toBe('BROLL_MEDIA_MISSING');
    expect(sink.state).toEqual({ closed: false, aborted: true });
    expect(sink.hashes).toEqual([]);
  });

  it('a picture that fails to decode mid-render stops the render there: error code, sink aborted', async () => {
    const BAD = '/pictures/bad.png';
    const fake = createFakeImageDecoder({ [PATH]: { width: 1000, height: 1000 } });
    const decoder = {
      ...fake,
      decode: (req: { path: string; maxSize: { width: number; height: number } }) =>
        req.path === BAD
          ? Promise.resolve(err(engineError('BROLL_UNSUPPORTED', 'bad.png is corrupt')))
          : fake.decode(req),
    };
    const items: BrollItem[] = [
      { id: 'shop', path: PATH, anchor: { startWord: 1, endWord: 3 }, layout: 'card' },
      { id: 'bad', path: BAD, anchor: { startWord: 5, endWord: 7 }, layout: 'card' },
    ];
    const broll: BrollMediaMap = {
      ...MEDIA,
      bad: { kind: 'image', path: BAD, width: 1000, height: 1000 },
    };
    const sink = recordingSink();
    const result = await job(fakeHarness({ imageDecoder: decoder }, stylesDir))({
      plan: { ...fixturePlan, broll: items },
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 90 }),
      sink,
      broll,
    });
    expect(result.ok ? 'ok' : result.error.code).toBe('BROLL_UNSUPPORTED');
    expect(sink.state).toEqual({ closed: false, aborted: true });
    // "bad" starts at 1850 ms (frame 55): the frames before it were written, none after.
    expect(sink.hashes.length).toBe(56);
  });
});

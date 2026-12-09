import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { buildTimeline, RenderReportSchema, type FrameRate } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../src/create-renderer.js';
import { captionEvents } from '../src/domain/caption-frame.js';
import { buildCaptionUnits } from '../src/domain/caption-units.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { longExample } from './fixtures/long-example.js';
import { fixtureAnalysis, fixturePlan, STYLES_DIR } from './render-harness.js';

/** End to end on the real hybrid engine (napi + CanvasKit) with the fixture style. */
const renderer = createRenderer({ stylesDir: STYLES_DIR });

async function run(frameCount: number, rate: FrameRate = { num: 30, den: 1 }) {
  const sink = recordingSink();
  const result = await renderer.render({
    plan: fixturePlan,
    analysis: fixtureAnalysis,
    source: syntheticSource({ frameCount, rate }),
    sink,
  });
  if (!result.ok) throw new Error(result.error.message);
  return { sink, report: RenderReportSchema.parse(result.value) };
}

function runHash(hashes: readonly string[]): string {
  return createHash('sha256').update(hashes.join('')).digest('hex');
}

/** Set W1_SAMPLE_PNG=<path> to save frame 20 (cue held, a caption lit) as a PNG. */
function saveSample(frame: Uint8Array | undefined): void {
  const path = process.env.W1_SAMPLE_PNG;
  if (path === undefined || frame === undefined) return;
  const canvas = createCanvas(1080, 1920);
  const clamped = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength);
  canvas.getContext('2d').putImageData(new ImageData(clamped, 1080, 1920), 0, 0);
  const small = createCanvas(540, 960);
  small.getContext('2d').drawImage(canvas, 0, 0, 540, 960);
  writeFileSync(path, small.toBuffer('image/png'));
}

describe('render end to end (real engine)', { timeout: 60_000 }, () => {
  it('gives the same frame hashes in two runs', async () => {
    const first = await run(21);
    saveSample(first.sink.last.frame);
    const second = await run(21);
    expect(first.sink.hashes).toHaveLength(21);
    expect(runHash(second.sink.hashes)).toBe(runHash(first.sink.hashes));
    // The frames really change (the source cycles 4 frames; the cue enters over 12).
    expect(new Set(first.sink.hashes).size).toBeGreaterThan(12);
  });

  it('reports caption events that match the domain', async () => {
    const { report } = await run(3);
    const units = buildCaptionUnits(buildTimeline(fixturePlan, fixtureAnalysis).words);
    expect(report.captionEvents).toEqual(captionEvents(units, { num: 30, den: 1 }));
    expect(report.cueEvents).toHaveLength(3);
  });

  it('renders a 60 fps source on the 60 fps grid', async () => {
    const rate = { num: 60, den: 1 };
    const { sink, report } = await run(60, rate);
    expect(sink.hashes).toHaveLength(60);
    expect(report).toMatchObject({ frames: 60, durationMs: 1000, frameRate: rate });
    const units = buildCaptionUnits(buildTimeline(fixturePlan, fixtureAnalysis).words);
    expect(report.captionEvents).toEqual(captionEvents(units, rate));
  });

  it('renders the long example with all twelve cues scheduled', async () => {
    const { plan, analysis } = longExample(4);
    const result = await renderer.render({
      plan,
      analysis,
      source: syntheticSource({ frameCount: 2 }),
      sink: recordingSink(),
    });
    expect(result.ok && result.value.cueEvents).toHaveLength(12);
  });

  it('warns CAPTION_GLYPH_MISSING with the real fonts', async () => {
    const plan = {
      ...fixturePlan,
      captions: { ...fixturePlan.captions, overrides: [{ word: 2, text: '你' }] },
    };
    const result = await renderer.render({
      plan,
      analysis: fixtureAnalysis,
      source: syntheticSource({ frameCount: 1 }),
      sink: recordingSink(),
    });
    expect(result.ok && result.value.issues.map((issue) => issue.code)).toEqual([
      'CAPTION_GLYPH_MISSING',
    ]);
  });
});

describe('listStyles and validateStyleSlots', { timeout: 60_000 }, () => {
  it('lists the fixture style with its slot schema', async () => {
    const styles = await renderer.listStyles();
    expect(styles.map((style) => [style.id, style.title])).toEqual([
      ['billboard-fixture', 'billboard-fixture'],
      ['presets-fixture', 'presets-fixture'],
    ]);
    expect(styles[0]?.slots).toMatchObject({ required: ['featured'] });
  });

  it('validates a plan against the style', async () => {
    expect(await renderer.validateStyleSlots(fixturePlan, fixtureAnalysis)).toEqual([]);
  });
});

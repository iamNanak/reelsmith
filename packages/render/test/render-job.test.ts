import { createHash } from 'node:crypto';
import { buildTimeline, engineError, err, RenderReportSchema } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { prepareRender } from '../src/application/prepare-render.js';
import { buildCaptionUnits } from '../src/domain/caption-units.js';
import { captionEvents } from '../src/domain/caption-frame.js';
import { recordingSink, syntheticSource } from './fakes/fake-frames.js';
import { createFakePainter } from './fakes/fake-painter.js';
import { fakeHarness, fixtureAnalysis, fixturePlan, job } from './render-harness.js';

const RATE = { num: 30, den: 1 };

function source(frameCount = 30, options = {}) {
  return syntheticSource({ frameCount, rate: RATE, ...options });
}

describe('render job on fakes: the happy path', { timeout: 60_000 }, () => {
  it('writes every frame, closes the sink and reports what it drew', async () => {
    const sink = recordingSink();
    const result = await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(),
      sink,
    });
    if (!result.ok) throw new Error(result.error.message);
    const report = RenderReportSchema.parse(result.value);
    expect(report).toMatchObject({ frames: 30, durationMs: 1000, outputPath: '/tmp/reel.mp4' });
    expect(sink.hashes).toHaveLength(30);
    expect(sink.state).toEqual({ closed: true, aborted: false });
    const units = buildCaptionUnits(buildTimeline(fixturePlan, fixtureAnalysis).words);
    expect(report.captionEvents).toEqual(captionEvents(units, RATE));
    expect(report.cueEvents.map((cue) => cue.id)).toEqual(['f-nobody', 'f-store', 'f-orders']);
    expect(report.issues).toEqual([]);
  });

  it('matches the cue events of the domain schedule', async () => {
    const result = await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(3),
      sink: recordingSink(),
    });
    const style = await fakeHarness().deps.styles.readStyle('billboard-fixture');
    if (!style.ok || !result.ok) throw new Error('setup');
    const prepared = prepareRender(fixturePlan, fixtureAnalysis, style.value);
    if (!prepared.ok) throw new Error(prepared.error.message);
    expect(result.value.cueEvents).toEqual(
      prepared.value.cues.map((cue) => ({
        slot: 'featured',
        id: cue.schedule.id,
        startMs: Math.round(cue.schedule.visibleFromMs),
        endMs: Math.round(cue.schedule.visibleToMs),
      })),
    );
  });

  it('draws background → cue → masked speaker → scrim → captions', async () => {
    const harness = fakeHarness();
    // Frame 20 (667 ms): the first cue is entering and "Nobody" is highlighted.
    await job(harness)({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(21),
      sink: recordingSink(),
    });
    const calls = harness.surfaces[0]?.calls ?? [];
    // The synthetic footage is bright behind the captions, so an adaptive scrim goes under them.
    expect(calls.slice(-5)).toEqual(['frame', 'layer', 'masked', 'layer', 'layer']);
  });

  it('hands the sink a new buffer each frame, which later frames never change', async () => {
    const kept: Uint8Array[] = [];
    const sink = recordingSink({ onWrite: () => undefined });
    const write = sink.write.bind(sink);
    sink.write = (frame) => (kept.push(frame), write(frame));
    await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(6),
      sink,
    });
    const hash = (frame: Uint8Array) => createHash('sha256').update(frame).digest('hex');
    expect(kept.map(hash)).toEqual(sink.hashes);
    expect(new Set(kept.map((frame) => frame.buffer)).size).toBe(6);
  });

  it('reports progress about once a second and 100% at the end', async () => {
    const seen: number[] = [];
    await job(fakeHarness())({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(12),
      sink: recordingSink(),
      onProgress: (p) => seen.push(Math.round(p.percent)),
    });
    // The fake clock moves 300 ms per reading, so progress comes every 4th frame.
    expect(seen).toEqual([33, 67, 100]);
  });
});

describe('render job on fakes: masks and captions', { timeout: 60_000 }, () => {
  it('skips the masked pass and warns MASK_UNAVAILABLE when analyze has no mask', async () => {
    const harness = fakeHarness();
    const analysis = { ...fixtureAnalysis, masks: { person: 'unavailable' as const } };
    const result = await job(harness)({
      plan: fixturePlan,
      analysis,
      source: source(5, { mask: false }),
      sink: recordingSink(),
    });
    expect(harness.surfaces[0]?.calls).not.toContain('masked');
    expect(result.ok && result.value.issues.map((issue) => issue.code)).toEqual([
      'MASK_UNAVAILABLE',
    ]);
  });

  it('skips the masked pass for frames whose alpha is all 255, with a warning', async () => {
    const harness = fakeHarness();
    const result = await job(harness)({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(4, { mask: false }),
      sink: recordingSink(),
    });
    expect(harness.surfaces[0]?.calls).not.toContain('masked');
    const issue = result.ok ? result.value.issues[0] : undefined;
    expect(issue).toMatchObject({ code: 'MASK_UNAVAILABLE', severity: 'warning' });
    expect(issue?.message).toContain('4 frames');
  });

  it('has no caption pass when captions are off', async () => {
    const harness = fakeHarness();
    const plan = { ...fixturePlan, captions: { ...fixturePlan.captions, enabled: false } };
    const result = await job(harness)({
      plan,
      analysis: fixtureAnalysis,
      source: source(21),
      sink: recordingSink(),
    });
    expect(harness.surfaces[0]?.calls.slice(-3)).toEqual(['frame', 'layer', 'masked']);
    expect(result.ok && result.value.captionEvents).toEqual([]);
  });

  it('warns CAPTION_GLYPH_MISSING for characters no font covers', async () => {
    const plan = {
      ...fixturePlan,
      captions: { ...fixturePlan.captions, overrides: [{ word: 1, text: '中文' }] },
    };
    const result = await job(fakeHarness())({
      plan,
      analysis: fixtureAnalysis,
      source: source(2),
      sink: recordingSink(),
    });
    expect(result.ok && result.value.issues.map((issue) => issue.code)).toEqual([
      'CAPTION_GLYPH_MISSING',
    ]);
  });
});

describe('render job on fakes: failures', { timeout: 60_000 }, () => {
  it('fails FEATURED_WORD_CUT before drawing, and aborts the sink', async () => {
    const sink = recordingSink();
    const cut = {
      id: 'cut-store',
      range: { startMs: 2300, endMs: 2800 },
      reason: 'manual' as const,
    };
    const result = await job(fakeHarness())({
      plan: { ...fixturePlan, cuts: [...fixturePlan.cuts, cut] },
      analysis: fixtureAnalysis,
      source: source(),
      sink,
    });
    expect(result.ok ? undefined : result.error.code).toBe('FEATURED_WORD_CUT');
    expect(sink.hashes).toEqual([]);
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });

  it('fails STYLE_UNKNOWN with a did-you-mean hint', async () => {
    const sink = recordingSink();
    const result = await job(fakeHarness())({
      plan: { ...fixturePlan, style: { ...fixturePlan.style, id: 'billboard-fixtur' } },
      analysis: fixtureAnalysis,
      source: source(),
      sink,
    });
    expect(result.ok ? undefined : result.error).toMatchObject({
      code: 'STYLE_UNKNOWN',
      hint: 'Did you mean `billboard-fixture`?',
    });
    expect(sink.state.aborted).toBe(true);
  });

  it('fails TEMPLATE_INVALID when the player cannot load the template', async () => {
    const painter = createFakePainter();
    const broken = {
      ...painter,
      loadCue: () => err(engineError('TEMPLATE_INVALID', 'The Lottie player could not read it.')),
    };
    const sink = recordingSink();
    const harness = fakeHarness({ createPainter: () => Promise.resolve(broken) });
    const result = await job(harness)({
      plan: fixturePlan,
      analysis: fixtureAnalysis,
      source: source(),
      sink,
    });
    expect(result.ok ? undefined : result.error.code).toBe('TEMPLATE_INVALID');
    expect(sink.state).toEqual({ closed: false, aborted: true });
  });
});

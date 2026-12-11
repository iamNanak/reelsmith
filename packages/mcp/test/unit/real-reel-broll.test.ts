import { engineError, err, ok, type EditPlan, type Sfx } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { brollEncoderSfx, brollRenderMedia } from '../../src/adapters/real/real-reel-broll.js';
import {
  createRealReelRenderer,
  type ReelEngines,
} from '../../src/adapters/real/real-reel-renderer.adapter.js';
import { brollMediaForRender } from '../../src/application/broll-media.js';
import type { BrollMediaMap, BrollProbe } from '../../src/ports/broll-probe.port.js';
import type { FileFacts, FileInspector } from '../../src/ports/work-store.port.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';

const planned: Sfx = { id: 'hit', trackId: 'pop', atMs: 500, gainDb: -6 };
const entry: Sfx = { id: 'broll-pic', trackId: 'whoosh', atMs: 900, gainDb: -10 };

function withPlan(broll: boolean, sfx?: Sfx[]): EditPlan {
  const plan = examplePlan();
  return {
    ...plan,
    audio: { ...plan.audio, ...(sfx === undefined ? {} : { sfx }) },
    ...(broll
      ? {
          broll: [
            { id: 'pic', path: '/p.jpg', anchor: { startWord: 0, endWord: 1 }, layout: 'full' },
          ],
        }
      : {}),
  };
}

function engine() {
  const calls: string[] = [];
  return {
    calls,
    brollSounds: () => {
      calls.push('brollSounds');
      return Promise.resolve(ok([entry]));
    },
    probeBroll: () => Promise.resolve(ok({})),
  };
}

describe('brollRenderMedia', () => {
  it('hands the render request signal to probeBroll; no B-roll probes nothing', async () => {
    const seen: (AbortSignal | undefined)[] = [];
    const engines = {
      probeBroll: (_plan: EditPlan, signal?: AbortSignal) => {
        seen.push(signal);
        return Promise.resolve(ok({}));
      },
    };
    const signal = new AbortController().signal;
    await brollRenderMedia(engines, { plan: withPlan(true), signal });
    await brollRenderMedia(engines, { plan: withPlan(false), signal });
    expect(seen).toEqual([signal]);
  });
});

describe('brollEncoderSfx', () => {
  it('opens the encoder with plan sfx followed by broll sounds', async () => {
    const e = engine();
    const result = await brollEncoderSfx(e, {
      plan: withPlan(true, [planned]),
      analysis: exampleAnalysis(),
    });
    expect(result).toEqual(ok([planned, entry]));
  });

  it('a plan without broll opens the encoder with exactly plan.audio.sfx (no call to brollSounds)', async () => {
    const e = engine();
    const plan = withPlan(false, [planned]);
    const result = await brollEncoderSfx(e, { plan, analysis: exampleAnalysis() });
    expect(result.ok && result.value).toBe(plan.audio.sfx);
    const none = await brollEncoderSfx(e, { plan: withPlan(false), analysis: exampleAnalysis() });
    expect(none.ok && none.value).toBeUndefined();
    expect(e.calls).toEqual([]);
  });
});

describe('render re-probes B-roll pictures (Review Focus: file changed after plan_edit)', () => {
  /** A disk whose files can be deleted or replaced between calls. */
  function disk() {
    const files = new Map<string, FileFacts>([
      ['/p.jpg', { realPath: '/p.jpg', sizeBytes: 10, mtimeMs: 1 }],
    ]);
    const inspector: FileInspector = {
      inspect: (path) => {
        const found = files.get(path);
        return Promise.resolve(
          found === undefined
            ? err(engineError('CLIP_NOT_FOUND', `There is no file at ${path}.`))
            : ok(found),
        );
      },
      sha256: () => Promise.resolve(''),
      freeBytes: () => Promise.resolve(0),
    };
    return { files, inspector };
  }

  /** Each probe answers with the file's size as its width, so a re-probe is visible. */
  const probe: BrollProbe = {
    probe: (req) =>
      Promise.resolve(ok({ kind: 'image', path: req.path, width: req.sizeBytes, height: 100 })),
  };

  function renderer(inspector: FileInspector) {
    const rendered: (BrollMediaMap | undefined)[] = [];
    const sink = { abort: () => Promise.resolve() };
    const engines: ReelEngines<string, typeof sink> = {
      openSourceFrames: () => ok('source'),
      openReelEncoder: () => Promise.resolve(ok(sink)),
      render: (req) => {
        rendered.push(req.broll);
        return Promise.resolve(err(engineError('STOP', 'stop after render was called')));
      },
      validateStyleSlots: () => Promise.resolve([]),
      brollSounds: () => Promise.resolve(ok([])),
      probeBroll: (plan) => brollMediaForRender({ files: inspector, probe }, plan),
      musicPath: (trackId) => ok(`/m/${trackId}.flac`),
      maskPath: () => undefined,
      faceTrackPath: () => undefined,
      emojiPops: () => [],
      exists: () => Promise.resolve(true),
      remove: () => Promise.resolve(),
    };
    return { reel: createRealReelRenderer(engines), rendered };
  }

  const request = () => ({
    plan: withPlan(true),
    analysis: exampleAnalysis(),
    outPath: '/out/r.mp4',
  });

  it('picture deleted after plan_edit → BROLL_FILE_NOT_FOUND before drawing; replaced → re-probed', async () => {
    const d = disk();
    const r = renderer(d.inspector);
    const first = await r.reel.render(request());
    expect(first.ok ? '' : first.error.message).toBe('stop after render was called');
    expect(r.rendered).toEqual([
      { pic: { kind: 'image', path: '/p.jpg', width: 10, height: 100 } },
    ]);

    d.files.delete('/p.jpg');
    const gone = await r.reel.render(request());
    expect(gone.ok ? undefined : gone.error.code).toBe('BROLL_FILE_NOT_FOUND');
    expect(r.rendered).toHaveLength(1);

    d.files.set('/p.jpg', { realPath: '/p.jpg', sizeBytes: 640, mtimeMs: 2 });
    await r.reel.render(request());
    expect(r.rendered.at(-1)).toEqual({
      pic: { kind: 'image', path: '/p.jpg', width: 640, height: 100 },
    });
  });

  it('a plan without broll renders with no broll field and probes nothing', async () => {
    const d = disk();
    d.files.clear();
    const r = renderer(d.inspector);
    await r.reel.render({ ...request(), plan: withPlan(false) });
    expect(r.rendered).toEqual([undefined]);
  });
});

/**
 * The draft's key promise: a window draws exactly the full render's frames. One real speech clip
 * (with a cut, a hook card, a B-roll clip and a video visual on the mural style) is rendered in
 * full while every RGBA frame is hashed before the encoder; then draft windows at scale 1 (stride
 * 1 and 2) hash theirs, and drafted[k] must equal full[firstFrame + k × stride]. A real draft at
 * scale 0.5 is checked with ffprobe and PSNR; the audio master against the reel's AAC packets. Skips on a machine without the engine.
 */
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok, type Analysis, type EditPlan } from '@reelsmith/schema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRealDraftRenderer } from '../../src/adapters/real/real-draft-renderer.adapter.js';
import { createRealReelRenderer } from '../../src/adapters/real/real-reel-renderer.adapter.js';
import { reelEngines, type ReelParts } from '../../src/container-clips.js';
import { draftEngines } from '../../src/container-draft.js';
import { createRealEngine, openReelParts } from '../../src/container-real.js';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import { realEngineMissing, realEnv } from '../real-engine.js';
import {
  REPO_STYLES,
  audioPackets,
  captureSink,
  draftPlan,
  draftPsnr,
  draftWindows,
  probeDraft,
  speechClip,
  teeSink,
  testClip,
} from './draft-range-support.js';

/** The md5 of each packet's payload (framemd5's sixth column). */
const payloads = (lines: string[]) => lines.map((line) => line.split(',')[5]?.trim());

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

interface Shared {
  readonly dir: string;
  readonly parts: ReelParts;
  readonly analysis: Analysis;
  readonly plan: EditPlan;
  readonly full: { hashes: string[]; first?: Uint8Array };
}

let shared: Shared | undefined;

async function setup(): Promise<Shared> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-draft-range-')));
  const workDir = join(dir, '.work');
  const env = realEnv({ REELSMITH_STYLES_DIR: REPO_STYLES });
  const options = { env, homeDir: dir, workDir, logger: silent };
  const engine = await createRealEngine(options);
  const opened = await openReelParts(options);
  if (!engine.ok || !opened.ok) throw new Error('the real engine did not start');
  const clipPath = await speechClip(dir);
  const analysed = await engine.value.analyzer.analyze({ path: clipPath, workDir, language: 'en' });
  if (!analysed.ok) throw new Error(`${analysed.error.code}: ${analysed.error.message}`);
  const media = {
    brollPath: await testClip(dir, 'broll.mp4'),
    videoPath: await testClip(dir, 'visual.mp4', '1280x720'),
  };
  const plan = draftPlan(analysed.value, media);
  const { parts } = opened.value;
  const full = await renderFull(parts, {
    plan,
    analysis: analysed.value,
    outPath: join(dir, 'full.mp4'),
  });
  return { dir, parts, analysis: analysed.value, plan, full };
}

/** The full render, hashing every frame on its way into the real reel encoder. */
async function renderFull(
  parts: ReelParts,
  req: { plan: EditPlan; analysis: Analysis; outPath: string },
): Promise<Shared['full']> {
  const full: Shared['full'] = { hashes: [] };
  const reel = reelEngines(parts);
  const renderer = createRealReelRenderer({
    ...reel,
    openReelEncoder: async (open) => {
      const sink = await reel.openReelEncoder(open);
      return sink.ok ? ok(teeSink(sink.value, full)) : sink;
    },
  });
  const rendered = await renderer.render(req);
  if (!rendered.ok) throw new Error(`${rendered.error.code}: ${rendered.error.message}`);
  return full;
}

/** One window drawn at scale 1 into a sink that only hashes the frames. */
async function drawnHashes(s: Shared, window: { startMs: number; endMs: number; stride: 1 | 2 }) {
  const hashes: string[] = [];
  const renderer = createRealDraftRenderer({
    ...draftEngines(s.parts),
    openDraftEncoder: () => Promise.resolve(ok(captureSink(hashes))),
  });
  const drawn = await renderer.video({
    plan: s.plan,
    analysis: s.analysis,
    ...window,
    scale: 1,
    outPath: join(s.dir, 'unused.mp4'),
  });
  if (!drawn.ok) throw new Error(`${drawn.error.code}: ${drawn.error.message}`);
  return { hashes, firstFrame: drawn.value.firstFrame, frameCount: drawn.value.frameCount };
}

const missing = realEngineMissing();
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS });

describe.skipIf(missing !== undefined)(
  `draft windows equal the full render (${missing ?? 'ready'})`,
  () => {
    beforeAll(async () => {
      shared = await setup();
    }, 10 * REAL_TEST_TIMEOUT_MS);

    afterAll(async () => {
      if (shared !== undefined) await rm(shared.dir, { recursive: true, force: true });
    });

    it('draws every window frame byte-equal to the full render, stride 1 and 2', async () => {
      const s = shared;
      if (s === undefined) throw new Error('no set-up');
      for (const window of draftWindows(s.plan, s.analysis)) {
        for (const stride of [1, 2] as const) {
          const drawn = await drawnHashes(s, { ...window, stride });
          const label = `${window.label} [${String(window.startMs)}, ${String(window.endMs)}] stride ${String(stride)}`;
          expect(drawn.hashes.length, label).toBe(drawn.frameCount);
          expect(drawn.frameCount, label).toBeGreaterThan(0);
          const expected = drawn.hashes.map((_, k) => s.full.hashes[drawn.firstFrame + k * stride]);
          expect(drawn.hashes, label).toEqual(expected);
        }
      }
    });

    it('writes a real draft MP4 whose timestamps start at 0 with every frame', async () => {
      const s = shared;
      if (s === undefined) throw new Error('no set-up');
      const outPath = join(s.dir, 'draft.mp4');
      const renderer = createRealDraftRenderer(draftEngines(s.parts));
      const window = { startMs: 0, endMs: 2000, stride: 1 as const, scale: 0.5 as const };
      const drawn = await renderer.video({
        plan: s.plan,
        analysis: s.analysis,
        ...window,
        outPath,
      });
      if (!drawn.ok) throw new Error(`${drawn.error.code}: ${drawn.error.message}`);
      const probed = await probeDraft(outPath);
      expect(probed.startTime).toBe(0);
      expect(probed.frames).toBe(drawn.value.frameCount);
      const first = s.full.first;
      if (first === undefined) throw new Error('no full frame 0');
      const rawPath = join(s.dir, 'full-0.rgba');
      await writeFile(rawPath, first);
      const psnr = await draftPsnr({ draftPath: outPath, rawPath, size: '1080x1920' });
      expect(psnr).toBeGreaterThanOrEqual(38);
    });

    it("writes the audio master with the full reel's own AAC packets", async () => {
      const s = shared;
      if (s === undefined) throw new Error('no set-up');
      const outPath = join(s.dir, 'master.m4a');
      const renderer = createRealDraftRenderer(draftEngines(s.parts));
      const master = await renderer.audio({ plan: s.plan, analysis: s.analysis, outPath });
      if (!master.ok) throw new Error(`${master.error.code}: ${master.error.message}`);
      const packets = await audioPackets(outPath);
      expect(packets.length).toBeGreaterThan(0);
      const reel = await audioPackets(join(s.dir, 'full.mp4'));
      // Same AAC packets (payload md5s). The reel's mux trims the stream at the last video frame,
      // so the master may carry one more packet at the end; timestamps differ by the muxers'
      // priming edit, which is why only the payloads are compared.
      expect(packets.length - reel.length).toBeGreaterThanOrEqual(0);
      expect(packets.length - reel.length).toBeLessThanOrEqual(1);
      expect(payloads(packets.slice(0, reel.length))).toEqual(payloads(reel));
    });
  },
);

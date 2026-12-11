import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryDraftStore } from '../../src/adapters/fakes/memory-draft-store.adapter.js';
import { createFsWorkStore } from '../../src/adapters/fs-work-store.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import { createNodeHasher, createSystemClock } from '../../src/adapters/system.adapter.js';
import { DraftService, type DraftRequest } from '../../src/application/draft-reel.js';
import type {
  DraftAudio,
  DraftAudioRequest,
  DraftRenderer,
  DraftVideo,
  DraftVideoRequest,
} from '../../src/ports/draft-renderer.port.js';
import type { WorkStore } from '../../src/ports/work-store.port.js';
import { exampleAnalysis, examplePlan } from '../fixtures.js';

interface Call<Req, T> {
  readonly req: Req;
  finish(value?: T): void;
  fail(error: EngineError): void;
}

const VIDEO: DraftVideo = {
  firstFrame: 0,
  frameCount: 90,
  fps: { num: 15, den: 1 },
  startMs: 0,
  endMs: 6_000,
  mime: 'video/mp4; codecs="avc1.64002A"',
};
const AUDIO: DraftAudio = { mime: 'audio/mp4; codecs="mp4a.40.2"', primingSec: 0.044 };

/** A renderer whose calls finish when the test says so (or answer ABORTED on their signal). */
function deferredRenderer(store: ReturnType<typeof createMemoryDraftStore>) {
  const videos: Call<DraftVideoRequest, DraftVideo>[] = [];
  const audios: Call<DraftAudioRequest, DraftAudio>[] = [];
  function deferred<Req extends { outPath: string; signal?: AbortSignal }, T>(
    calls: Call<Req, T>[],
    fallback: T,
  ) {
    return (req: Req): Promise<Result<T, EngineError>> =>
      new Promise((resolve) => {
        req.signal?.addEventListener('abort', () => {
          resolve(err(engineError('ABORTED', 'Render was cancelled.')));
        });
        calls.push({
          req,
          finish: (value) => {
            store.write(basename(req.outPath), 1_000);
            resolve(ok(value ?? fallback));
          },
          fail: (error) => {
            resolve(err(error));
          },
        });
      });
  }
  const renderer: DraftRenderer = {
    video: deferred(videos, VIDEO),
    audio: deferred(audios, AUDIO),
  };
  return { renderer, videos, audios };
}

/** Lets pending promise callbacks run (the service awaits a few store calls first). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let home: string;
let work: WorkStore;

async function savePlan(planId: string, plan: EditPlan): Promise<void> {
  await work.savePlan({ analysisId: plan.source.analysisId, planId, plan });
}

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-draft-')));
  work = createFsWorkStore(home);
  const clipPath = join(home, 'take1.mov');
  await writeFile(clipPath, 'fake clip bytes');
  const facts = await createNodeFileInspector().inspect(clipPath);
  if (!facts.ok) throw new Error(facts.error.message);
  const base = exampleAnalysis();
  const analysis = { ...base, media: { ...base.media, path: clipPath } };
  await work.saveAnalysis({
    analysis,
    stamp: { sizeBytes: facts.value.sizeBytes, mtimeMs: facts.value.mtimeMs },
  });
  const source = { kind: 'clip', path: clipPath, analysisId: analysis.id };
  await savePlan('pl-one', examplePlan({ source }));
  const captions = { enabled: true, emphasis: [], overrides: [{ word: 2, text: 'HI' }] };
  await savePlan('pl-two', examplePlan({ source, captions }));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

function service() {
  const store = createMemoryDraftStore();
  const fake = deferredRenderer(store);
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const drafts = new DraftService({
    renderer: fake.renderer,
    store,
    work,
    files: createNodeFileInspector(),
    hasher: createNodeHasher(),
    clock: createSystemClock(),
    logger,
    engine: '1:test',
  });
  return { drafts, store, ...fake };
}

const ask = (over: Partial<DraftRequest> = {}): DraftRequest => ({
  planId: 'pl-one',
  startMs: 0,
  endMs: 6_000,
  scale: 0.5,
  stride: 'auto',
  options: {},
  look: {},
  audio: false,
  ...over,
});

describe('DraftService', () => {
  it('second identical draft is cached', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    expect(await first).toMatchObject({ ok: true, value: { cached: false, firstFrame: 0 } });
    const touch = vi.spyOn(s.store, 'touch');
    const second = await s.drafts.draft(ask());
    expect(second).toMatchObject({ ok: true, value: { cached: true, frameCount: 90 } });
    expect(s.videos).toHaveLength(1);
    expect(touch).toHaveBeenCalled();
    expect(second.ok && second.value.videoPath).toBe(s.videos[0]?.req.outPath);
  });

  it('a different window aborts the running one (latest wins)', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    await settle();
    const second = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000 }));
    expect(await first).toEqual(err(engineError('ABORTED', 'A newer draft replaced this one.')));
    expect(s.videos[0]?.req.signal?.aborted).toBe(true);
    await settle();
    s.videos[1]?.finish();
    expect(await second).toMatchObject({ ok: true, value: { cached: false } });
  });

  it('the same key joins the running draft', async () => {
    const s = service();
    const first = s.drafts.draft(ask());
    const second = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    const [a, b] = await Promise.all([first, second]);
    expect(s.videos).toHaveLength(1);
    expect(a.ok && b.ok && a.value.videoPath === b.value.videoPath).toBe(true);
  });

  it('the same window with and without audio is one draft', async () => {
    const s = service();
    const fast = s.drafts.draft(ask());
    const full = s.drafts.draft(ask({ audio: true }));
    await settle();
    s.videos[0]?.finish();
    s.audios[0]?.finish();
    expect(await fast).toMatchObject({ ok: true });
    expect(await full).toMatchObject({ ok: true, value: { audioMime: AUDIO.mime } });
    expect(s.videos).toHaveLength(1);
  });

  it('a caller abort with no other waiter aborts the work', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask(), caller.signal);
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.videos[0]?.req.signal?.aborted).toBe(true);
  });

  it('one caller aborting leaves the work running for another waiter', async () => {
    const s = service();
    const caller = new AbortController();
    const first = s.drafts.draft(ask(), caller.signal);
    const second = s.drafts.draft(ask());
    await settle();
    caller.abort();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(s.videos[0]?.req.signal?.aborted).toBe(false);
    s.videos[0]?.finish();
    expect(await second).toMatchObject({ ok: true });
  });

  it('audio master is built once per audio key and survives a caption edit', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    expect(s.videos).toHaveLength(1);
    expect(s.audios).toHaveLength(1);
    s.videos[0]?.finish();
    s.audios[0]?.finish();
    expect(await first).toMatchObject({
      ok: true,
      value: { audioMime: AUDIO.mime, audioPrimingSec: 0.044 },
    });
    const second = s.drafts.draft(ask({ planId: 'pl-two', audio: true }));
    await settle();
    s.videos[1]?.finish();
    const answer = await second;
    expect(s.audios).toHaveLength(1);
    expect(answer).toMatchObject({ ok: true, value: { audioPath: s.audios[0]?.req.outPath } });
  });

  it('a newer window never aborts the audio master', async () => {
    const s = service();
    const first = s.drafts.draft(ask({ audio: true }));
    await settle();
    const second = s.drafts.draft(ask({ startMs: 6_000, endMs: 12_000, audio: true }));
    await settle();
    expect(s.audios[0]?.req.signal?.aborted).toBe(false);
    expect(s.audios).toHaveLength(1);
    s.videos[1]?.finish();
    s.audios[0]?.finish();
    expect(await first).toMatchObject({ ok: false, error: { code: 'ABORTED' } });
    expect(await second).toMatchObject({ ok: true, value: { audioMime: AUDIO.mime } });
  });

  it('a bad look is the same error render gives', async () => {
    const s = service();
    const look = { emojiOverrides: [{ word: 1, emoji: 'not-an-emoji' }] };
    const result = await s.drafts.draft(ask({ look }));
    expect(result).toMatchObject({ ok: false, error: { code: 'EMOJI_UNKNOWN' } });
    expect(s.videos).toHaveLength(0);
  });

  it('writes meta then prunes with the new files kept', async () => {
    const s = service();
    for (let k = 0; k < 301; k++) s.store.write(`v-old-${String(k)}.mp4`, 1);
    const first = s.drafts.draft(ask());
    await settle();
    s.videos[0]?.finish();
    const answer = await first;
    if (!answer.ok) throw new Error(answer.error.message);
    const name = basename(answer.value.videoPath);
    const names = (await s.store.list()).map((file) => file.name);
    expect(names).toContain(name);
    expect(names).toContain(`${name}.json`);
    expect(names).not.toContain('v-old-0.mp4');
    expect(names).not.toContain('v-old-1.mp4');
    expect(await s.store.readMeta(name)).toEqual(VIDEO);
  });

  it('start removes stale drafts and parts', async () => {
    const s = service();
    s.store.write('v-x.mp4.part', 1);
    s.store.write('v-y.mp4', 1);
    await s.drafts.start();
    const names = (await s.store.list()).map((file) => file.name);
    expect(names).toEqual(['v-y.mp4']);
  });
});

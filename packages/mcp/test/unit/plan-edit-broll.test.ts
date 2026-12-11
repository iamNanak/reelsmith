import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRenderer } from '@reelsmith/render';
import { ok, parseEditPlan } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeBrollProbe } from '../../src/adapters/fakes/fake-broll-probe.js';
import { createFakeSlotValidator } from '../../src/adapters/fakes/fake-engine.adapter.js';
import { createRealSlotValidator } from '../../src/adapters/real/real-slot-validator.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/node-file-inspector.adapter.js';
import { createNodeHasher } from '../../src/adapters/system.adapter.js';
import type { Adapters } from '../../src/container.js';
import { planIdFromHash } from '../../src/domain/naming.js';
import { canonicalJson } from '../../src/domain/plan-input.js';
import type { BrollProbe } from '../../src/ports/broll-probe.port.js';
import type { FileInspector } from '../../src/ports/work-store.port.js';
import { startHarness, type Harness } from '../harness.js';

let h: Harness | undefined;
let temp: string | undefined;

afterEach(async () => {
  await h?.close();
  h = undefined;
  if (temp !== undefined) await rm(temp, { recursive: true, force: true });
  temp = undefined;
});

async function start(overrides: Partial<Adapters> = {}) {
  const harness = await startHarness({ overrides });
  h = harness;
  const clipPath = await harness.clip('take1.mov', 'original bytes');
  const analyzed = await harness.call('analyze', { clipPath });
  const analysisId = String(analyzed.structured['analysisId']);
  const picture = async (name: string) => {
    await mkdir(join(harness.home, 'Pictures'), { recursive: true });
    const path = join(harness.home, 'Pictures', name);
    await writeFile(path, 'picture bytes');
    return path;
  };
  const planWith = (items: Record<string, unknown>[]) =>
    harness.plan(clipPath, analysisId, {
      broll: items.map((item, i) => ({
        id: `pic-${String(i)}`,
        anchor: i === 0 ? { startWord: 0, endWord: 3 } : { startWord: 13, endWord: 16 },
        layout: 'card',
        ...item,
      })),
    });
  return { harness, clipPath, analysisId, picture, planWith };
}

function issues(structured: Record<string, unknown>, key = 'issues') {
  return (structured[key] as { code: string; path: string; severity: string; hint?: string }[]).map(
    (i) => [i.code, i.path],
  );
}

describe('plan_edit with broll', () => {
  it('missing picture → BROLL_FILE_NOT_FOUND at broll[0].path; folder → BROLL_NOT_READABLE', async () => {
    const s = await start();
    const result = await s.harness.call('plan_edit', {
      plan: s.planWith([{ path: join(s.harness.home, 'nope.jpg') }, { path: s.harness.home }]),
    });
    expect(result.isError).toBe(true);
    expect(issues(result.structured)).toEqual([
      ['BROLL_FILE_NOT_FOUND', 'broll[0].path'],
      ['BROLL_NOT_READABLE', 'broll[1].path'],
    ]);
  });

  it('~ in broll path is expanded, and the same file twice → one inspect and one probe', async () => {
    const node = createNodeFileInspector();
    const inspected: string[] = [];
    const files: FileInspector = {
      ...node,
      inspect: (path) => {
        inspected.push(path);
        return node.inspect(path);
      },
    };
    const fake = createFakeBrollProbe();
    const probed: string[] = [];
    const brollProbe: BrollProbe = {
      probe: (req) => {
        probed.push(req.path);
        return fake.probe(req);
      },
    };
    const s = await start({ files, brollProbe });
    const path = await s.picture('a b ü.jpg');
    const typed = '~/Pictures/a b ü.jpg';
    const result = await s.harness.call('plan_edit', {
      plan: s.planWith([{ path: typed }, { path }]),
    });
    expect(result.isError).toBe(false);
    expect(inspected.filter((p) => p === path)).toEqual([path]);
    expect(probed).toEqual([path]);
  });

  it('plan_edit accepts a video b-roll; HEIC on linux → BROLL_HEIC_UNSUPPORTED', async () => {
    const s = await start({ brollProbe: createFakeBrollProbe({ os: 'linux' }) });
    const result = await s.harness.call('plan_edit', {
      plan: s.planWith([
        { path: await s.picture('clip.mp4') },
        { path: await s.picture('a.heic') },
      ]),
    });
    expect(result.isError).toBe(true);
    expect(issues(result.structured)).toEqual([['BROLL_HEIC_UNSUPPORTED', 'broll[1].path']]);
  });

  it("video b-roll: render's real validateBroll issues reach plan_edit", async () => {
    // The example plan's "billboard" style, served from render's fixture style.
    const fixture = '../../../render/test/fixtures/static-style/billboard-fixture/';
    temp = await mkdtemp(join(tmpdir(), 'reelsmith-styles-'));
    const stylesDir = join(temp, 'styles');
    await cp(fileURLToPath(new URL(fixture, import.meta.url)), join(stylesDir, 'billboard'), {
      recursive: true,
    });
    const real = createRealSlotValidator(createRenderer({ stylesDir }));
    const validator = {
      ...createFakeSlotValidator(),
      validateBroll: real.validateBroll.bind(real),
    };
    const fake = createFakeBrollProbe();
    const brollProbe: BrollProbe = {
      probe: async (req) => {
        const found = await fake.probe(req);
        if (!found.ok || !req.path.includes('hdr')) return found;
        return ok({ ...found.value, hdr: true as const });
      },
    };
    const s = await start({ validator, brollProbe });
    // The fake probe's clips are 5 s at 30 fps: 10 ms left is under one frame, 50 ms is two.
    const past = await s.harness.call('plan_edit', {
      plan: s.planWith([{ path: await s.picture('clip.mp4'), trimStartMs: 4990 }]),
    });
    expect(past.isError).toBe(true);
    expect(issues(past.structured)).toContainEqual(['BROLL_TRIM_PAST_END', 'broll[0].trimStartMs']);
    const short = await s.harness.call('plan_edit', {
      plan: s.planWith([{ path: await s.picture('hdr.mp4'), trimStartMs: 4950 }]),
    });
    expect(short.isError).toBe(false);
    const warned = issues(short.structured, 'warnings');
    expect(warned).toContainEqual(['BROLL_CLIP_SHORT', 'broll[0].path']);
    expect(warned).toContainEqual(['BROLL_HDR_APPROXIMATE', 'broll[0].path']);
  });

  it('unknown sound "wosh" → SFX_UNKNOWN warning, did you mean "whoosh"', async () => {
    const s = await start();
    const result = await s.harness.call('plan_edit', {
      plan: s.planWith([{ path: await s.picture('a.jpg'), sound: 'wosh' }]),
    });
    expect(result.isError).toBe(false);
    expect(issues(result.structured, 'warnings')).toContainEqual(['SFX_UNKNOWN', 'broll[0].sound']);
    expect(result.text).toContain('Did you mean "whoosh"?');
  });

  it('a valid broll plan saves and replies with the look line naming each B-roll middle', async () => {
    const s = await start();
    const result = await s.harness.call('plan_edit', {
      plan: s.planWith([{ path: await s.picture('a.jpg') }, { path: await s.picture('b.png') }]),
    });
    expect(result.isError).toBe(false);
    expect(result.text).toMatch(/B-roll: after render, call look with atMs \[\d+, \d+\]/);
    const lines = result.text.split('\n');
    expect(lines.at(-1)).toBe('next: call render with this planId.');
  });

  it('a plan without broll: no inspect/probe calls for pictures, same planId as before', async () => {
    const probed: string[] = [];
    const fake = createFakeBrollProbe();
    const s = await start({
      brollProbe: {
        probe: (req) => {
          probed.push(req.path);
          return fake.probe(req);
        },
      },
    });
    const result = await s.harness.call('plan_edit', {
      plan: s.harness.plan(s.clipPath, s.analysisId),
    });
    expect(result.isError).toBe(false);
    expect(probed).toEqual([]);
    expect(result.text).not.toContain('B-roll');
    // The id is the hash of the plan as sent: nothing (no empty broll) was added to it.
    const planId = String(result.structured['planId']);
    const saved = await s.harness.container.services.work.loadPlan(planId);
    expect(saved.ok && 'broll' in saved.value).toBe(false);
    const sent = parseEditPlan(s.harness.plan(s.clipPath, s.analysisId));
    const hash = createNodeHasher().sha256Hex(canonicalJson(sent.ok ? sent.value : {}));
    expect(planId).toBe(planIdFromHash(hash));
  });
});

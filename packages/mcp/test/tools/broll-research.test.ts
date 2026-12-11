import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzedAndPlanned, startHarness, type Harness } from '../harness.js';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const clean = {
  logos: false,
  hud: false,
  cursor: false,
  subtitles: false,
  subjectCentred: true,
  showsClaim: true,
};

async function researched(harness: Harness) {
  const ids = await analyzedAndPlanned(harness);
  const result = await harness.call('research_broll', {
    analysisId: ids.analysisId,
    planId: ids.planId,
    topic: 'AI-generated feature film',
    subjects: ['San Xing Dui'],
  });
  const beats = result.structured['beats'] as { id: string; role: string }[];
  return { ...ids, result, researchId: String(result.structured['researchId']), beats };
}

async function logged(harness: Harness) {
  const r = await researched(harness);
  const own = await harness.clip('own-broll.mp4');
  const beat = r.beats[0]?.id ?? 'r1';
  const result = await harness.call('log_broll_candidate', {
    researchId: r.researchId,
    candidates: [
      {
        beat,
        platform: 'youtube',
        source: 'https://www.youtube.com/watch?v=abcdefghijk',
        creator: '@studio',
        title: 'Official trailer',
        proves: 'the film itself on screen',
        showsClaim: true,
        publishedAt: '2026-12-09',
        durationSec: 150,
      },
      {
        beat,
        platform: 'file',
        source: own,
        creator: 'you',
        title: 'Own phone clip',
        proves: 'a cinema crowd',
        showsClaim: false,
      },
    ],
  });
  return { ...r, beat, own, result };
}

async function approved(harness: Harness, args: Record<string, unknown>) {
  const plan = await harness.call('plan_broll_download', args);
  const token = (plan.structured['approval'] as { token: string }).token;
  return { plan, token };
}

describe('research_broll', () => {
  it('returns beats with what must be shown and the searches in the method’s order', async () => {
    h = await startHarness();
    const { result, researchId } = await researched(h);
    expect(result.isError).toBe(false);
    expect(researchId).toMatch(/^rr-[0-9a-f]{12}$/u);
    expect(result.text).toMatch(/r1 \[hook\]/u);
    const tasks = result.structured['tasks'] as { tier: string; platform: string }[];
    expect(tasks[0]).toMatchObject({ tier: 'trending', platform: 'x' });
    const order = ['trending', 'official', 'creators', 'receipts'];
    const ranks = tasks.map((t) => order.indexOf(t.tier));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(result.text).toContain('run the searches with your own web tools');
  });
});

describe('the research flow', () => {
  it('logs, approves, downloads, checks, places and credits, refusing anything unapproved', async () => {
    h = await startHarness();
    const { researchId, beat, result } = await logged(h);
    expect(result.text).toMatch(/c2 → r1 \[scene-only\]/u);

    const proxies = await approved(h, { researchId, kind: 'proxy', candidates: ['c1', 'c2'] });
    expect(proxies.plan.text).toContain('c1-official-trailer-proxy');
    expect(proxies.plan.text).toContain('on disk, nothing to download');

    const refused = await h.call('download_broll', { researchId, approvalToken: 'ok-guess' });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('BROLL_NOT_APPROVED');

    const dry = await h.call('download_broll', {
      researchId,
      approvalToken: proxies.token,
      dryRun: true,
    });
    expect(dry.text).toContain('dry run: nothing downloaded');
    expect(dry.structured['done']).toEqual([]);

    const got = await h.call('download_broll', { researchId, approvalToken: proxies.token });
    expect(got.text).toContain('all approved files are on disk.');

    const pick = { candidate: 'c1', beat, inSec: 10, outSec: 11.5 };
    const look = await h.call('check_broll_window', { researchId, windows: [pick] });
    expect(look.text).toMatch(
      /w1 c1 → r1 10\.00–11\.50 s: NEEDS-EYES; crop .* 1080×810 at 0\.75x/u,
    );
    expect(look.images.length).toBeGreaterThan(0);
    const passed = await h.call('check_broll_window', {
      researchId,
      windows: [{ ...pick, eyes: clean }],
    });
    expect(passed.text).toContain('w1 c1 → r1 10.00–11.50 s: PASS');

    const sections = await approved(h, { researchId, kind: 'sections', height: 2160 });
    expect(sections.plan.text).toContain('c1-official-trailer_9.5-12.0');
    await h.call('download_broll', { researchId, approvalToken: sections.token });

    const placed = await h.call('place_broll_windows', { researchId });
    const commands = placed.structured['commands'] as {
      visual: { data: unknown; layout: string };
    }[];
    expect(commands[0]?.visual).toMatchObject({ layout: 'split', data: { startMs: 500 } });

    const credits = await h.call('write_broll_credits', { researchId, outDir: h.home });
    const path = String(credits.structured['path']);
    expect(path).toBe(join(h.home, 'ai-generated-feature-film credits.txt'));
    const text = await readFile(path, 'utf8');
    expect(text).toContain(
      'Official trailer: @studio · https://www.youtube.com/watch?v=abcdefghijk · used 10.0–11.5 s (r1)',
    );
    expect(text).toContain('Permission still needed');
  });

  it('asks for a proxy before checking a web candidate', async () => {
    h = await startHarness();
    const { researchId, beat } = await logged(h);
    const early = await h.call('check_broll_window', {
      researchId,
      windows: [{ candidate: 'c1', beat, inSec: 1, outSec: 2 }],
    });
    expect(early.text).toContain('BROLL_NO_PROXY');
  });
});

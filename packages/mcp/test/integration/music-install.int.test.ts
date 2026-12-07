/**
 * Opt-in, needs the network and the real engine: REELSMITH_NETWORK_TESTS=1 pnpm test:integration.
 * One music track end to end through MCP: plan_edit warns and render refuses while it is not
 * installed; install_assets downloads the CC0 original from its source (sha256-checked) and
 * processes it; render then mixes it under the speech, and the reel meets the loudness target.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REAL_TEST_TIMEOUT_MS } from '../contract/timeouts.js';
import { startHarness, untilDone, type Harness } from '../harness.js';
import {
  ffmpegPath,
  fixturePlan,
  makeSpeechClip,
  realEngineMissing,
  realEnv,
} from '../real-engine.js';

const run = promisify(execFile);
const missing = realEngineMissing();
const NETWORK = process.env['REELSMITH_NETWORK_TESTS'] === '1';
/** The smallest catalogue track (1.1 MB Ogg). */
const TRACK = 'catchy-swing';
vi.setConfig({ testTimeout: REAL_TEST_TIMEOUT_MS * 2 });

let home = '';
let h: Harness;

beforeAll(async () => {
  if (!NETWORK || missing !== undefined) return;
  home = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-music-e2e-')));
  const env = realEnv({ REELSMITH_ASSETS_DIR: join(home, 'assets') });
  h = await startHarness({ waitMs: 50_000, realEnv: env });
}, 120_000);

afterAll(async () => {
  if (home === '') return;
  await h.close();
  await rm(home, { recursive: true, force: true });
});

async function loudness(path: string): Promise<{ lufs: number; peak: number }> {
  const args = [
    '-hide_banner',
    '-nostats',
    '-i',
    path,
    '-af',
    'ebur128=peak=true',
    '-f',
    'null',
    '-',
  ];
  const { stderr } = await run(ffmpegPath(), args, { maxBuffer: 64 * 1024 * 1024 });
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  return { lufs, peak };
}

describe.skipIf(!NETWORK || missing !== undefined)(
  `music via install_assets (${missing ?? 'ready'})`,
  () => {
    it('warns, refuses, installs from the source, then renders with the track at -14 LUFS', async () => {
      const clipPath = await makeSpeechClip(home, { name: 'take1.mp4', repeat: 2 });
      let analyzed = await h.call('analyze', { clipPath, language: 'en' });
      if (analyzed.structured['analysisId'] === undefined) {
        await untilDone(h, analyzed.structured['jobId']);
        analyzed = await h.call('analyze', { clipPath, language: 'en' });
      }
      const stored = await h.container.services.work.loadAnalysis(
        String(analyzed.structured['analysisId']),
      );
      if (!stored.ok) throw new Error(stored.error.message);
      const base = fixturePlan(stored.value.analysis);
      const music = {
        id: 'music-1',
        trackId: TRACK,
        duckDb: 12,
        gainDb: -8,
        fit: 'loop' as const,
        fadeOutMs: 1500,
      };
      const plan = { ...base, audio: { ...base.audio, music } };

      const warned = await h.call('plan_edit', { plan });
      expect(warned.text).toContain(`install_assets {"ids":["music:${TRACK}"]}`);
      const planId = String(warned.structured['planId']);
      const refused = await h.call('render', { planId });
      expect(refused.isError || refused.text.includes('ASSET_NOT_INSTALLED')).toBe(true);
      if (!refused.isError) await untilDone(h, refused.structured['jobId']);

      const installing = await h.call('install_assets', { ids: [`music:${TRACK}`] });
      expect(installing.text).toContain(`downloading music:${TRACK} (CC0-1.0)`);
      const installed = await untilDone(h, installing.structured['jobId']);
      expect(installed.structured['state']).toBe('succeeded');
      expect(installed.structured['installed']).toEqual([`music:${TRACK}`]);

      const clean = await h.call('plan_edit', { plan });
      expect(clean.text).not.toContain('ASSET_NOT_INSTALLED');
      const rendering = await h.call('render', { planId: String(clean.structured['planId']) });
      const done = await untilDone(h, rendering.structured['jobId']);
      expect(done.structured['state'], done.text).toBe('succeeded');
      const outputs = done.structured['outputs'] as { outputPath: string }[] | undefined;
      const reel = outputs?.[0]?.outputPath ?? String(done.structured['outputPath']);
      const measured = await loudness(reel);
      console.log(
        `reel with music:${TRACK}: ${String(measured.lufs)} LUFS, peak ${String(measured.peak)} dBFS (${reel})`,
      );
      expect(Math.abs(measured.lufs + 14)).toBeLessThanOrEqual(1);
    });
  },
);

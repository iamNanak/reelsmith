// Integration: the parsers and detectors read REAL ffmpeg output, measured on the synthetic clips.
// Skipped when ffmpeg/ffprobe are missing.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { goldenDir } from '../../manifest.js';
import { hasTool, runTool, type ToolRun } from '../run-tool.js';
import { SYNTHETIC_CLIPS, syntheticArgs, type SyntheticClip } from '../synthetic.js';
import {
  checkAvSync,
  detectBeepOnsets,
  detectFlashOnsets,
  lumaArgs,
  parseMetadataSeries,
  rmsArgs,
} from './av-sync.js';
import { checkDurations, parseProbeDurations, probeDurationArgs } from './duration.js';
import { ebur128Args, parseEbur128Summary } from './loudness.js';

// Its own folder, so it never races the generator test that runs in parallel.
const outDir = join(goldenDir, 'output', 'synthetic-measure');
const haveFfmpeg = hasTool('ffmpeg') && hasTool('ffprobe');

function clip(id: SyntheticClip['id']): SyntheticClip {
  const found = SYNTHETIC_CLIPS.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no synthetic clip ${id}`);
  return found;
}

async function run(tool: ToolRun): Promise<{ stdout: string; stderr: string }> {
  const result = await runTool(tool);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const file = (entry: SyntheticClip): string => join(outDir, entry.file);

describe.skipIf(!haveFfmpeg)('checks on real ffmpeg output', () => {
  beforeAll(async () => {
    mkdirSync(outDir, { recursive: true });
    const made = SYNTHETIC_CLIPS.map((entry) =>
      run({ bin: 'ffmpeg', args: syntheticArgs(entry, outDir) }),
    );
    await Promise.all(made);
  }, 60_000);

  it('finds every flash and beep of the A/V clip, in sync within one frame', async () => {
    const sync = clip('av-sync');
    const luma = await run({ bin: 'ffmpeg', args: lumaArgs(file(sync)) });
    const rms = await run({ bin: 'ffmpeg', args: rmsArgs(file(sync)) });

    const flashesMs = detectFlashOnsets(
      parseMetadataSeries(luma.stdout, 'lavfi.signalstats.YAVG'),
      sync.fps,
    );
    const beepsMs = detectBeepOnsets(
      parseMetadataSeries(rms.stdout, 'lavfi.astats.Overall.RMS_level'),
      10,
    );

    expect(flashesMs).toEqual(sync.markersMs);
    expect(checkAvSync({ flashesMs, beepsMs, fps: sync.fps }).status).toBe('pass');
  });

  it('reads integrated loudness and true peak of the speech clip', async () => {
    const { stderr } = await run({
      bin: 'ffmpeg',
      args: ebur128Args(file(clip('speech-silences'))),
    });

    const parsed = parseEbur128Summary(stderr);

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value.integratedLufs).toBeLessThan(0);
    expect(parsed.ok && parsed.value.truePeakDbtp).toBeLessThan(0);
  });

  it.each(SYNTHETIC_CLIPS)(
    '$id streams last as long as the clip, within one frame',
    async (entry) => {
      const { stdout } = await run({ bin: 'ffprobe', args: probeDurationArgs(file(entry)) });
      const streams = parseProbeDurations(stdout);
      if (!streams.ok) throw new Error(streams.error);

      const result = checkDurations({
        streams: streams.value,
        expectedMs: entry.durationMs,
        fps: entry.fps,
      });

      expect(result.detail).toBe('every stream matches the timeline within one frame');
    },
  );
});

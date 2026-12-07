import { copyFile, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createFfmpegAudioExtractor,
  createFfmpegStillExtractor,
  createFfprobeMediaProbe,
} from '../../src/adapters/ffmpeg.adapter.js';
import { createNodeFileInspector } from '../../src/adapters/fs-files.adapter.js';
import { createNodeProcessRunner } from '@reelsmith/platform';
import {
  audioExtractorContract,
  fileInspectorContract,
  mediaProbeContract,
  stillExtractorContract,
} from '../contract/media.contract.js';
import { bin, clip } from './env.js';

const good = clip('talking-head-01', 'webm');
const ready = bin.ffmpeg !== undefined && bin.ffprobe !== undefined && good !== undefined;
const runner = createNodeProcessRunner();
const deps = { runner, ffmpeg: bin.ffmpeg ?? 'ffmpeg', ffprobe: bin.ffprobe ?? 'ffprobe' };

let work = '';
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'reelsmith-ffmpeg-'));
});
afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

const paths = { good: good ?? '', missing: '/nope/missing.mov' };
const written = (path: string) =>
  stat(path).then(
    (info) => info.size > 44,
    () => false,
  );

describe.skipIf(!ready)('ffprobe MediaProbe (real)', () => {
  mediaProbeContract(() => createFfprobeMediaProbe(deps), paths);

  it('handles spaces and non-ASCII in the path', async () => {
    const odd = join(work, 'clip é 日本.webm');
    await copyFile(paths.good, odd);
    const result = await createFfprobeMediaProbe(deps).probe({ path: odd });
    expect(result.ok && result.value.width).toBe(480);
  });

  it('reports a file that is not media as INPUT_CORRUPT', async () => {
    const junk = join(work, 'junk.mov');
    await copyFile(fileURLToPath(import.meta.url), junk);
    const result = await createFfprobeMediaProbe(deps).probe({ path: junk });
    expect(!result.ok && result.error.code).toBe('INPUT_CORRUPT');
  });

  it('reports a missing ffprobe binary as TOOL_MISSING', async () => {
    const result = await createFfprobeMediaProbe({ runner, ffprobe: '/nope/ffprobe' }).probe({
      path: paths.good,
    });
    expect(!result.ok && result.error.code).toBe('TOOL_MISSING');
  });
});

describe.skipIf(!ready)('node FileInspector (real)', () => {
  fileInspectorContract(createNodeFileInspector, paths);
});

describe.skipIf(!ready)('ffmpeg AudioExtractor (real)', () => {
  audioExtractorContract(() => createFfmpegAudioExtractor(deps), {
    ...paths,
    get output() {
      return join(work, 'audio.wav');
    },
    written,
  });

  it('kills a running ffmpeg when aborted', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const pending = createFfmpegStillExtractor(deps).extract({
      input: paths.good,
      atMs: Array.from({ length: 40 }, (_, k) => k * 1500),
      outDir: join(work, 'aborted'),
      signal: controller.signal,
    });
    setTimeout(() => {
      controller.abort();
    }, 30);
    const result = await pending;
    expect(!result.ok && result.error.code).toBe('ABORTED');
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe.skipIf(!ready)('ffmpeg StillExtractor (real)', () => {
  stillExtractorContract(() => createFfmpegStillExtractor(deps), {
    ...paths,
    get outDir() {
      return join(work, 'stills');
    },
  });
});

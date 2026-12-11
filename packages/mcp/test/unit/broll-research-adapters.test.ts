import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Command, ProcessRunner } from '@reelsmith/platform';
import { err, ok } from '@reelsmith/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { createFfmpegFramePixels } from '../../src/adapters/research/ffmpeg-frame-pixels.adapter.js';
import { createFsResearchStore } from '../../src/adapters/research/fs-research-store.adapter.js';
import {
  createYtDlpDownloader,
  ytDlpArgs,
} from '../../src/adapters/research/ytdlp-downloader.adapter.js';
import type { DownloadItem, ResearchRecord } from '../../src/domain/broll-research.js';

/** Answers each command from `reply`, and remembers what ran. */
function fakeRunner(reply: (cmd: Command) => Uint8Array | 'fail'): {
  runner: ProcessRunner;
  ran: Command[];
} {
  const ran: Command[] = [];
  const runner = {
    run: (cmd: Command) => {
      ran.push(cmd);
      const out = reply(cmd);
      return Promise.resolve(
        out === 'fail'
          ? err({ kind: 'exit' as const, command: cmd.file, exitCode: 1, stderrTail: 'ERROR: 403' })
          : ok({ exitCode: 0, stdout: out, stderrTail: '' }),
      );
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  } satisfies ProcessRunner;
  return { runner, ran };
}

const text = (s: string) => new TextEncoder().encode(s);

const section: DownloadItem = {
  fileName: 'c1-reveal_9.5-13.5',
  candidate: 'c1',
  source: 'https://youtu.be/abcdefghijk',
  kind: 'section',
  fromSec: 9.5,
  toSec: 13.5,
  height: 2160,
  estimatedBytes: 10_000_000,
};

describe('yt-dlp downloader', () => {
  it('asks for only the section, video only, at the height, and prints the file it wrote', () => {
    const args = ytDlpArgs(section, '/w/rr');
    expect(args).toEqual([
      '--no-playlist',
      '--no-progress',
      '-f',
      'bv*[height<=2160]/b[height<=2160]',
      '--download-sections',
      '*9.50-13.50',
      '--force-keyframes-at-cuts',
      '-o',
      join('/w/rr', 'c1-reveal_9.5-13.5.%(ext)s'),
      '--no-simulate',
      '--print',
      'after_move:filepath',
      'https://youtu.be/abcdefghijk',
    ]);
  });

  it('says the user must install it when it is not on PATH, and never bundles it', async () => {
    const { runner, ran } = fakeRunner(() => text(''));
    const d = createYtDlpDownloader({ runner, findBinary: () => Promise.resolve(undefined) });
    const got = await d.available();
    expect(got.ok).toBe(false);
    if (!got.ok) {
      expect(got.error.code).toBe('BROLL_DOWNLOADER_MISSING');
      expect(got.error.message).toContain('GPL');
    }
    expect(ran).toEqual([]);
  });

  it('runs the user’s copy and returns the path it printed', async () => {
    const { runner, ran } = fakeRunner(() => text('[info] x\n/w/rr/c1-reveal_9.5-13.5.webm\n'));
    const d = createYtDlpDownloader({
      runner,
      findBinary: () => Promise.resolve('/opt/bin/yt-dlp'),
    });
    const got = await d.download(section, { folder: '/w/rr' });
    expect(got).toEqual(ok('/w/rr/c1-reveal_9.5-13.5.webm'));
    expect(ran[0]?.file).toBe('/opt/bin/yt-dlp');
  });

  it('reports a failed download with yt-dlp’s own error', async () => {
    const { runner } = fakeRunner(() => 'fail');
    const d = createYtDlpDownloader({
      runner,
      findBinary: () => Promise.resolve('/opt/bin/yt-dlp'),
    });
    const got = await d.download(section, { folder: '/w/rr' });
    expect(got.ok ? '' : `${got.error.code} ${got.error.hint ?? ''}`).toBe(
      'BROLL_DOWNLOAD_FAILED ERROR: 403',
    );
  });
});

describe('ffmpeg frame pixels', () => {
  it('reads a turned phone clip as tall', async () => {
    const probeJson = {
      streams: [{ width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] }],
      format: { duration: '12.5' },
    };
    const { runner } = fakeRunner(() => text(JSON.stringify(probeJson)));
    const px = createFfmpegFramePixels({ runner, findBinary: (n) => Promise.resolve(`/bin/${n}`) });
    expect(await px.probe('/c.mov')).toEqual(ok({ width: 1080, height: 1920, durationMs: 12_500 }));
  });

  it('reads one small RGB frame per time, its height from the bytes', async () => {
    const { runner, ran } = fakeRunner(() => new Uint8Array(4 * 3 * 3));
    const px = createFfmpegFramePixels({ runner, findBinary: (n) => Promise.resolve(`/bin/${n}`) });
    const got = await px.read({ path: '/c.mov', atMs: [0, 1500], width: 4 });
    expect(got.ok && got.value.map((f) => [f.atMs, f.width, f.height])).toEqual([
      [0, 4, 3],
      [1500, 4, 3],
    ]);
    expect(ran[1]?.args).toContain('1.500');
  });

  it('says ffmpeg is missing', async () => {
    const { runner } = fakeRunner(() => text(''));
    const px = createFfmpegFramePixels({ runner, findBinary: () => Promise.resolve(undefined) });
    const got = await px.read({ path: '/c.mov', atMs: [0], width: 4 });
    expect(got.ok ? '' : got.error.code).toBe('TOOL_MISSING');
  });
});

let dir: string | undefined;
afterEach(async () => {
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('research store', () => {
  it('saves and loads a record, and refuses unknown ids', async () => {
    dir = await mkdtemp(join(tmpdir(), 'rr-'));
    const store = createFsResearchStore(dir);
    const record: ResearchRecord = {
      version: 1,
      id: 'rr-0123456789ab',
      analysisId: 'an-1',
      topic: 't',
      subjects: [],
      day: '2026-12-11',
      beats: [],
      tasks: [],
      candidates: [],
      windows: [],
      downloads: [],
    };
    expect(await store.save(record)).toEqual(ok(undefined));
    expect(await store.load(record.id)).toEqual(ok(record));
    const unknown = await store.load('rr-ffffffffffff');
    expect(unknown.ok ? '' : unknown.error.code).toBe('BROLL_RESEARCH_UNKNOWN');
    expect(store.folderFor(record.id)).toBe(join(dir, 'broll-research', record.id));
  });
});

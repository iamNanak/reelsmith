import { Readable } from 'node:stream';
import type {
  Command,
  ProcessError,
  ProcessExit,
  ProcessOutput,
  ProcessRunner,
  RunningProcess,
} from '@reelsmith/platform';
import { err, ok, type Result } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createYtDlpVideoFetcher } from '../../src/adapters/video/ytdlp-video.adapter.js';
import type { DownloadProgress } from '../../src/ports/video-fetcher.port.js';

const URL = 'https://www.youtube.com/watch?v=dY7Gt90_O98';
const text = (s: string) => new TextEncoder().encode(s);

interface Script {
  run?: (cmd: Command) => Result<ProcessOutput, ProcessError>;
  lines?: string[];
  exit?: Result<ProcessExit, ProcessError>;
}

function fakeRunner(script: Script): { runner: ProcessRunner; ran: Command[] } {
  const ran: Command[] = [];
  const runner: ProcessRunner = {
    run: (cmd) => {
      ran.push(cmd);
      const out =
        script.run?.(cmd) ?? ok({ exitCode: 0, stdout: text('2026.12.12\n'), stderrTail: '' });
      return Promise.resolve(out);
    },
    spawn: (cmd): RunningProcess => {
      ran.push(cmd);
      const stdout = Readable.from([(script.lines ?? []).map((l) => `${l}\n`).join('')]);
      return {
        stdin: null,
        stdout,
        done: () => Promise.resolve(script.exit ?? ok({ exitCode: 0, stderrTail: '' })),
      };
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  return { runner, ran };
}

const find = (have: string[]) => (name: string) =>
  Promise.resolve(have.includes(name) ? `/bin/${name}` : undefined);
const ALL = ['yt-dlp', 'ffmpeg', 'deno'];
const exitErr = (stderrTail: string): Result<never, ProcessError> =>
  err({ kind: 'exit', command: 'yt-dlp', exitCode: 1, stderrTail });
const req = { url: URL, videoId: 'dY7Gt90_O98', folder: '/w/dl' };

describe('yt-dlp video adapter', () => {
  it('reports DOWNLOADER_MISSING when yt-dlp is not found', async () => {
    const { runner, ran } = fakeRunner({});
    const fetcher = createYtDlpVideoFetcher({ runner, findBinary: find([]) });
    const r = await fetcher.available();
    expect(!r.ok && r.error.code).toBe('DOWNLOADER_MISSING');
    expect(ran).toEqual([]);
  });

  it('available gives the version and the helpers it found', async () => {
    const { runner } = fakeRunner({});
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).available();
    expect(r).toEqual({
      ok: true,
      value: {
        program: '/bin/yt-dlp',
        version: '2026.12.12',
        ffmpeg: '/bin/ffmpeg',
        deno: '/bin/deno',
      },
    });
  });

  it('probe parses the JSON', async () => {
    const json = JSON.stringify({ id: 'dY7Gt90_O98', title: 'T', channel: 'C', duration: 343 });
    const { runner, ran } = fakeRunner({
      run: (cmd) =>
        cmd.args.includes('-J')
          ? ok({ exitCode: 0, stdout: text(json), stderrTail: '' })
          : ok({ exitCode: 0, stdout: text('v1\n'), stderrTail: '' }),
    });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).probe(URL);
    expect(r.ok && r.value.videoId).toBe('dY7Gt90_O98');
    expect(ran.at(-1)?.args.at(-1)).toBe(URL);
  });

  it('probe classifies yt-dlp stderr', async () => {
    const { runner } = fakeRunner({
      run: (cmd) =>
        cmd.args.includes('-J')
          ? exitErr('ERROR: [youtube] x: Private video')
          : ok({ exitCode: 0, stdout: text('v'), stderrTail: '' }),
    });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).probe(URL);
    expect(!r.ok && r.error.code).toBe('LINK_PRIVATE');
  });

  it('probe says so when the JSON cannot be read', async () => {
    const { runner } = fakeRunner({
      run: (cmd) =>
        ok({ exitCode: 0, stdout: text(cmd.args.includes('-J') ? '<html>' : 'v'), stderrTail: '' }),
    });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).probe(URL);
    expect(!r.ok && r.error.code).toBe('DOWNLOAD_FAILED');
    expect(!r.ok && r.error.message).toBe('yt-dlp returned unreadable video details.');
  });

  it('probe maps an abort to ABORTED', async () => {
    const { runner } = fakeRunner({
      run: (cmd) =>
        cmd.args.includes('-J')
          ? err({ kind: 'aborted', command: 'yt-dlp', stderrTail: '' })
          : ok({ exitCode: 0, stdout: text('v'), stderrTail: '' }),
    });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).probe(URL);
    expect(!r.ok && r.error.code).toBe('ABORTED');
  });

  it('download reports rising percents, then merging once, and returns the printed path', async () => {
    const { runner } = fakeRunner({
      lines: [
        '[youtube] dY7Gt90_O98: Downloading webpage',
        'RSP downloading 1000 NA 8000 137',
        'RSP downloading 8000 8000 8000 137',
        'RSP finished 8000 8000 8000 137',
        'RSP downloading 1000 NA 2000 140',
        'RSP downloading 2000 2000 2000 140',
        'RSP finished 2000 2000 2000 140',
        '',
        '/w/dl/dY7Gt90_O98.mp4',
      ],
    });
    const seen: DownloadProgress[] = [];
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).download(
      { ...req, expectedBytes: 10_000 },
      { onProgress: (p) => seen.push(p) },
    );
    expect(r).toEqual({ ok: true, value: { path: '/w/dl/dY7Gt90_O98.mp4', lowQuality: false } });
    const percents = seen.flatMap((p) =>
      p.stage === 'downloading' && p.percent !== undefined ? [p.percent] : [],
    );
    expect(percents.length).toBeGreaterThan(2);
    expect([...percents].sort((a, b) => a - b)).toEqual(percents);
    expect(seen.filter((p) => p.stage === 'merging')).toHaveLength(1);
    expect(seen.at(-1)?.stage).toBe('merging');
  });

  it('download without ffmpeg is lowQuality', async () => {
    const { runner } = fakeRunner({ lines: ['/w/dl/x.mp4'] });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(['yt-dlp']) }).download(req);
    expect(r.ok && r.value.lowQuality).toBe(true);
  });

  it('download classifies a failing exit', async () => {
    const { runner } = fakeRunner({
      exit: exitErr('ERROR: [youtube] x: This video is unavailable'),
    });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).download(req);
    expect(!r.ok && r.error.code).toBe('LINK_UNAVAILABLE');
  });

  it('download with exit 0 and no path line fails clearly', async () => {
    const { runner } = fakeRunner({ lines: ['RSP finished 1 1 1 137'] });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).download(req);
    expect(!r.ok && r.error.code).toBe('DOWNLOAD_FAILED');
    expect(!r.ok && r.error.message).toBe('yt-dlp finished without writing a file.');
    expect(!r.ok && r.error.hint).toContain('8 GB');
  });

  it('download maps an abort to ABORTED', async () => {
    const { runner } = fakeRunner({
      exit: err({ kind: 'aborted', command: 'yt-dlp', stderrTail: '' }),
    });
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(ALL) }).download(req);
    expect(!r.ok && r.error.code).toBe('ABORTED');
  });

  it('a range without ffmpeg is refused and nothing runs', async () => {
    const { runner, ran } = fakeRunner({});
    const r = await createYtDlpVideoFetcher({ runner, findBinary: find(['yt-dlp']) }).download({
      ...req,
      range: { fromSec: 1, toSec: 5 },
    });
    expect(!r.ok && r.error.code).toBe('LINK_RANGE_NEEDS_FFMPEG');
    expect(!r.ok && r.error.message).toBe('Downloading only part of a video needs ffmpeg.');
    expect(ran.filter((c) => !c.args.includes('--version'))).toEqual([]);
  });
});

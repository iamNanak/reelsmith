import { readFile, stat } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProcessPort } from './process-run.js';
import { YTDLP_MISSING } from './style-learn.js';
import { fakeProc, fakeTools, makeHome, postJson, startProducer } from './test-harness.js';

let home = '';
let server: Server | undefined;

beforeEach(async () => {
  home = await makeHome();
});
afterEach(() => {
  server?.close();
});

async function start(replies: Parameters<typeof fakeTools>[0], proc?: ProcessPort) {
  const fake = fakeTools(replies);
  const started = await startProducer({
    home,
    tools: fake.tools,
    ...(proc === undefined ? {} : { proc }),
  });
  server = started.server;
  return { ...fake, base: started.base };
}

const probe = (seconds: number) =>
  JSON.stringify({
    streams: [
      { codec_type: 'video', width: 1080, height: 1920, r_frame_rate: '30/1' },
      { codec_type: 'audio' },
    ],
    format: { duration: String(seconds) },
  });

describe('uploads', () => {
  it('streams a dropped file into the studio folder and serves it back', async () => {
    const { base } = await start({});
    const res = await fetch(`${base}/api/upload?name=${encodeURIComponent('my take 1.mov')}`, {
      method: 'POST',
      body: Buffer.from('fake video bytes'),
    });
    const body = (await res.json()) as { path: string };
    expect(body.path).toMatch(/\.studio[\\/]uploads[\\/]\d+-my-take-1\.mov$/);
    expect(await readFile(body.path, 'utf8')).toBe('fake video bytes');
  });
});

describe('joining clips', () => {
  const clips = () => [
    join(home, '.work', 'an-1', 'plan-abc.json'),
    join(home, '.work', 'an-1', 'plan-def.json'),
  ];

  it('probes each clip, joins them with the OS encoder and records the clip boundaries', async () => {
    const seconds = [12.5, 8];
    const { proc, runs } = fakeProc({
      have: ['ffmpeg', 'ffprobe'],
      run: (cmd) =>
        cmd.endsWith('ffprobe')
          ? { code: 0, stdout: probe(seconds.shift() ?? 1), stderr: '' }
          : { code: 0, stdout: '', stderr: '' },
    });
    const { base } = await start({}, proc);
    const body = await postJson(`${base}/api/join`, { paths: clips() });
    expect(body['segments']).toEqual([
      { path: clips()[0], startMs: 0, endMs: 12500 },
      { path: clips()[1], startMs: 12500, endMs: 20500 },
    ]);
    const ffmpeg = runs.find((r) => r.cmd.endsWith('ffmpeg'))?.args ?? [];
    expect(ffmpeg).toContain('h264_videotoolbox');
    expect(ffmpeg.join(' ')).not.toContain('libx264');
    expect(ffmpeg.join(' ')).toContain('concat=n=2:v=1:a=1');
    const info = (await (
      await fetch(`${base}/api/join-info?path=${encodeURIComponent(String(body['path']))}`)
    ).json()) as { segments: unknown[] };
    expect(info.segments).toHaveLength(2);
    const again = await postJson(`${base}/api/join`, { paths: clips() });
    expect(again).toMatchObject({ reused: true });
  });

  it('asks for at least two clips and for FFmpeg on PATH', async () => {
    const { base } = await start({}, fakeProc({}).proc);
    expect((await postJson(`${base}/api/join`, { paths: [clips()[0]] }))['status']).toBe(400);
    expect((await postJson(`${base}/api/join`, { paths: clips() }))['status']).toBe(424);
  });
});

describe('style from a link or a file', () => {
  const profile = {
    version: 1,
    id: 'p',
    name: 'Ref',
    reels: 1,
    cuts: { perMinute: 20, medianShotMs: 3000 },
    captions: { yFraction: 0.7, case: 'upper', wordsPerLine: 1 },
    music: { present: true, bpm: 128 },
  };

  it('says yt-dlp is missing instead of fetching anything', async () => {
    const { base, calls } = await start({}, fakeProc({}).proc);
    const body = await postJson(`${base}/api/style/learn`, {
      link: 'https://www.instagram.com/reel/abc/',
    });
    expect(body).toMatchObject({ status: 424, error: YTDLP_MISSING });
    expect(calls).toEqual([]);
  });

  it('fetches a link with the user’s yt-dlp, then learns it with clone_style (following its job)', async () => {
    const { proc, runs } = fakeProc({
      have: ['yt-dlp'],
      run: () => ({ code: 0, stdout: '/tmp/ref.mp4\n', stderr: '' }),
    });
    const { base, calls } = await start(
      {
        clone_style: [
          { structured: { jobId: 'cj-1' } },
          { structured: { profile, reels: [], warnings: [] } },
        ],
        job_status: [{ structured: { state: 'succeeded' } }],
      },
      proc,
    );
    const body = await postJson(`${base}/api/style/learn`, {
      link: 'https://youtube.com/shorts/x',
      name: 'Ref',
    });
    expect(body).toMatchObject({ ok: true, profile, reference: '/tmp/ref.mp4' });
    expect(runs[0]?.args.slice(-2)).toEqual(['--', 'https://youtube.com/shorts/x']);
    expect(calls.map((c) => c.name)).toEqual(['clone_style', 'job_status', 'clone_style']);
  });

  it('refuses a link that is not http(s)', async () => {
    const { base } = await start({}, fakeProc({ have: ['yt-dlp'] }).proc);
    expect(
      (await postJson(`${base}/api/style/learn`, { link: 'file:///etc/passwd' }))['status'],
    ).toBe(400);
  });

  it('applies what was learned as one undoable revise step', async () => {
    const { base, calls } = await start({
      list_assets: [
        {
          structured: {
            sounds: [],
            musicTracks: [{ id: 'funky-house', installed: true, moods: ['upbeat'] }],
          },
        },
      ],
      revise: [{ structured: { planId: 'pl-def' } }],
    });
    const body = await postJson(`${base}/api/style/apply`, {
      analysisId: 'an-1',
      planId: 'pl-abc',
      profile,
    });
    expect(body).toMatchObject({ ok: true, planId: 'pl-def' });
    const revise = calls.filter((c) => c.name === 'revise');
    expect(revise).toHaveLength(1);
    expect(revise[0]?.args['description']).toBe('Style from “Ref”');
    expect(revise[0]?.args['commands']).toEqual(
      expect.arrayContaining([
        { op: 'set_caption_tweaks', tweaks: { uppercase: true, lines: 'word' } },
        expect.objectContaining({
          op: 'set_music',
          music: expect.objectContaining({ trackId: 'funky-house' }) as unknown,
        }),
        expect.objectContaining({ op: 'add_camera_move' }),
      ]),
    );
  });
});

describe('brand kit', () => {
  it('saves a cleaned kit in the studio folder and applies its plan parts as one step', async () => {
    const { base, calls } = await start({ revise: [{ structured: { planId: 'pl-def' } }] });
    const saved = await postJson(`${base}/api/brand`, {
      name: 'Acme',
      colours: ['#FF0066', 'red'],
      musicTrackId: 'funky-house',
      vocabulary: [
        { from: 'store', to: 'Store™' },
        { from: 'never said', to: 'x' },
      ],
      evil: true,
    });
    expect(saved['kit']).toEqual({
      name: 'Acme',
      colours: ['#FF0066'],
      fontIds: [],
      vocabulary: [
        { from: 'store', to: 'Store™' },
        { from: 'never said', to: 'x' },
      ],
      applyToNew: false,
      musicTrackId: 'funky-house',
    });
    expect((await stat(join(home, '.studio', 'brand-kit.json'))).isFile()).toBe(true);
    await postJson(`${base}/api/brand/apply`, { analysisId: 'an-1', planId: 'pl-abc' });
    const revise = calls.find((c) => c.name === 'revise')?.args;
    expect(revise?.['description']).toBe('Brand kit “Acme”');
    expect(revise?.['commands']).toEqual([
      {
        op: 'set_music',
        music: {
          id: 'music-1',
          trackId: 'funky-house',
          gainDb: -8,
          duckDb: 12,
          fit: 'loop',
          fadeOutMs: 1500,
        },
      },
      { op: 'set_caption_replace', from: 'store', to: 'Store™' },
    ]);
  });
});

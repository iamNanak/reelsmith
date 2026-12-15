import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { downloadArgs, probeArgs } from '../../src/adapters/video/ytdlp-video-args.js';

const URL = 'https://www.youtube.com/watch?v=dY7Gt90_O98';
const FORMAT = [
  '-f',
  'bv*+ba[format_note*=original]/bv*+ba/b',
  '-S',
  'res:1080,vcodec:h264,acodec:m4a',
  '--merge-output-format',
  'mp4',
];
const BASE = ['--ignore-config', '--no-playlist', '--no-warnings', '--encoding', 'utf-8'];
const TAIL = [
  '--max-filesize',
  '8G',
  '--newline',
  '--progress',
  '--progress-template',
  'download:RSP %(progress.status)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(info.format_id)s',
  '-o',
  join('/w/dl', 'dY7Gt90_O98.%(ext)s'),
  '--print',
  'after_move:filepath',
  '--',
  URL,
];
const req = { url: URL, videoId: 'dY7Gt90_O98', folder: '/w/dl' };

describe('probeArgs', () => {
  it('with ffmpeg and deno', () => {
    expect(probeArgs(URL, { ffmpeg: '/bin/ffmpeg', deno: '/bin/deno' })).toEqual([
      ...BASE,
      '--js-runtimes',
      'deno:/bin/deno',
      ...FORMAT,
      '--ffmpeg-location',
      '/bin/ffmpeg',
      '-J',
      '--',
      URL,
    ]);
  });

  it('without ffmpeg or deno asks for one file with sound', () => {
    expect(probeArgs(URL, {})).toEqual([...BASE, '-f', 'b', '-S', 'res:1080', '-J', '--', URL]);
  });
});

describe('downloadArgs', () => {
  it('whole video with ffmpeg, no deno', () => {
    expect(downloadArgs(req, { ffmpeg: '/bin/ffmpeg' })).toEqual([
      ...BASE,
      ...FORMAT,
      '--ffmpeg-location',
      '/bin/ffmpeg',
      '--restrict-filenames',
      ...TAIL,
    ]);
  });

  it('adds deno when known', () => {
    const args = downloadArgs(req, { ffmpeg: '/bin/ffmpeg', deno: '/bin/deno' });
    expect(args.slice(5, 7)).toEqual(['--js-runtimes', 'deno:/bin/deno']);
  });

  it('a range adds the section and exact cuts before the size limit', () => {
    const args = downloadArgs(
      { ...req, range: { fromSec: 60, toSec: 70 } },
      { ffmpeg: '/bin/ffmpeg' },
    );
    expect(args).toEqual([
      ...BASE,
      ...FORMAT,
      '--ffmpeg-location',
      '/bin/ffmpeg',
      '--restrict-filenames',
      '--download-sections',
      '*60-70',
      '--force-keyframes-at-cuts',
      ...TAIL,
    ]);
  });

  it('without ffmpeg takes one file', () => {
    expect(downloadArgs(req, {})).toEqual([
      ...BASE,
      '-f',
      'b',
      '-S',
      'res:1080',
      '--restrict-filenames',
      ...TAIL,
    ]);
  });

  it('keeps the URL last after "--" and never mentions cookies', () => {
    const args = downloadArgs(req, { ffmpeg: '/f', deno: '/d' });
    expect(args.at(-1)).toBe(URL);
    expect(args.at(-2)).toBe('--');
    expect(args.join(' ')).not.toMatch(/cookie/i);
  });

  it('prints in UTF-8, so a non-ASCII home folder survives on Windows', () => {
    const args = downloadArgs(req, {});
    expect(args.slice(3, 5)).toEqual(['--encoding', 'utf-8']);
  });

  it('escapes % in the folder part of -o, not in the template', () => {
    const args = downloadArgs({ ...req, folder: '/w/100% sure' }, {});
    expect(args[args.indexOf('-o') + 1]).toBe(join('/w/100%% sure', 'dY7Gt90_O98.%(ext)s'));
  });
});

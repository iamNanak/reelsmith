import { engineError, err, ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { parseProbeJson, type ProbeFacts } from '../domain/probe-facts.js';
import type { HostOs } from '../domain/toolchain.js';
import type { FileHead } from '../ports/file-head.port.js';
import type { Command, ProcessRunner } from '../ports/process-runner.port.js';
import { probeBroll } from './probe-broll.js';

const heicHead = new Uint8Array(32);
heicHead.set(new TextEncoder().encode('ftypheic'), 4);
const jpegHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

const imageFacts: ProbeFacts = {
  formatName: 'image2',
  durationMs: 40,
  video: {
    codec: 'mjpeg',
    width: 640,
    height: 360,
    displayWidth: 640,
    displayHeight: 360,
    rotation: 0,
    pixFmt: 'yuvj420p',
    bitDepth: 8,
    frameCount: 1,
  },
};

function setup(options: {
  head: Uint8Array;
  os: HostOs;
  cached?: boolean;
  probeOk?: boolean;
  facts?: ProbeFacts;
  sipsFails?: boolean;
  listing?: { name: string; sizeBytes: number; mtimeMs: number }[] | 'fails' | 'throws';
}) {
  const sips: Command[] = [];
  const probed: string[] = [];
  const made: string[] = [];
  const renamed: string[][] = [];
  const removed: string[] = [];
  const touched: string[] = [];
  const runner: ProcessRunner = {
    run: (cmd) => {
      sips.push(cmd);
      if (options.sipsFails === true) {
        const error = { kind: 'exit' as const, command: cmd.file, stderrTail: 'boom' };
        return Promise.resolve(err(error));
      }
      return Promise.resolve(ok({ exitCode: 0, stdout: new Uint8Array(), stderrTail: '' }));
    },
    spawn: () => {
      throw new Error('not used');
    },
    spawnFrames: () => {
      throw new Error('not used');
    },
  };
  const fileHead: FileHead = {
    readHead: () => Promise.resolve(ok(options.head)),
    exists: () => Promise.resolve(options.cached === true),
    rename: (from, to) => {
      renamed.push([from, to]);
      return Promise.resolve(ok(true as const));
    },
    touch: (path) => {
      touched.push(path);
      return Promise.resolve();
    },
    remove: (path) => {
      removed.push(path);
      return Promise.resolve();
    },
    list: () => {
      if (options.listing === 'throws') throw new Error('boom');
      if (options.listing === 'fails')
        return Promise.resolve(err(engineError('INPUT_UNREADABLE', 'no')));
      return Promise.resolve(ok(options.listing ?? []));
    },
    makeDir: (path) => {
      made.push(path);
      return Promise.resolve(ok(true as const));
    },
  };
  const deps = {
    runner,
    fileHead,
    os: options.os,
    probe: {
      probe: (path: string) => {
        probed.push(path);
        return Promise.resolve(
          options.probeOk === false
            ? err(engineError('INPUT_CORRUPT', 'ffprobe could not describe the file.'))
            : ok(options.facts ?? imageFacts),
        );
      },
    },
  };
  return { deps, sips, probed, made, renamed, removed, touched };
}

const req = { path: '/in/p.heic', sizeBytes: 5, mtimeMs: 7, workDir: '/work' };

describe('probeBroll', () => {
  it.each<HostOs>(['win32', 'linux'])(
    'HEIC on %s is BROLL_HEIC_UNSUPPORTED with a save-as hint, without probing',
    async (os) => {
      const { deps, sips, probed } = setup({ head: heicHead, os });
      const result = await probeBroll(deps, req);
      expect(!result.ok && result.error.code).toBe('BROLL_HEIC_UNSUPPORTED');
      expect(!result.ok && result.error.hint).toMatch(/JPEG or PNG/);
      expect(sips).toHaveLength(0);
      expect(probed).toHaveLength(0);
    },
  );

  it('HEIC on darwin runs sips once into broll-cache, probing the PNG', async () => {
    const { deps, sips, probed, made, renamed } = setup({ head: heicHead, os: 'darwin' });
    const result = await probeBroll(deps, req);
    expect(sips).toHaveLength(1);
    expect(sips[0]?.file).toBe('/usr/bin/sips');
    const part = sips[0]?.args.at(-1) ?? '';
    expect(part).toMatch(/^\/work\/broll-cache\/[0-9a-f]{16}\.png\.\d+-[0-9a-f]{8}\.part$/);
    const out = part.replace(/\.\d+-[0-9a-f]{8}\.part$/, '');
    expect(renamed).toEqual([[part, out]]);
    expect(made).toEqual(['/work/broll-cache']);
    expect(probed).toEqual([out]);
    expect(result).toEqual({
      ok: true,
      value: { kind: 'image', path: out, width: 640, height: 360 },
    });
  });

  it('two conversions of one HEIC at once write different .part files (process id + random)', async () => {
    const { deps, sips } = setup({ head: heicHead, os: 'darwin' });
    await Promise.all([probeBroll(deps, req), probeBroll(deps, req)]);
    const parts = sips.map((cmd) => cmd.args.at(-1));
    expect(parts).toHaveLength(2);
    expect(parts[0]).not.toBe(parts[1]);
    expect(parts[0]).toContain(`.png.${String(process.pid)}-`);
  });

  it('reuses the cached PNG without running sips', async () => {
    const { deps, sips, probed } = setup({ head: heicHead, os: 'darwin', cached: true });
    const result = await probeBroll(deps, req);
    expect(sips).toHaveLength(0);
    expect(probed[0]).toMatch(/broll-cache\/[0-9a-f]{16}\.png$/);
    expect(result.ok).toBe(true);
  });

  const old = (i: number) => ({ name: `o${String(i)}.png`, sizeBytes: 1, mtimeMs: i });
  const crowded = Array.from({ length: 201 }, (_, i) => old(i));

  it('prunes the oldest cache file after a conversion, never the new one', async () => {
    const { deps, removed } = setup({ head: heicHead, os: 'darwin', listing: crowded });
    const result = await probeBroll(deps, req);
    expect(result.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(removed.filter((p) => !p.endsWith('.part'))).toEqual(['/work/broll-cache/o0.png']);
  });

  it('a cache hit touches the cached file', async () => {
    const { deps, touched } = setup({ head: heicHead, os: 'darwin', cached: true });
    await probeBroll(deps, req);
    expect(touched).toHaveLength(1);
    expect(touched[0]).toMatch(/^\/work\/broll-cache\/.+\.png$/);
  });

  it('prunes after a cache hit too', async () => {
    const { deps, removed } = setup({
      head: heicHead,
      os: 'darwin',
      cached: true,
      listing: crowded,
    });
    await probeBroll(deps, req);
    await new Promise((r) => setTimeout(r, 0));
    expect(removed).toEqual(['/work/broll-cache/o0.png']);
  });

  it.each(['fails', 'throws'] as const)(
    'a cache listing that %s never fails the probe',
    async (listing) => {
      const { deps } = setup({ head: heicHead, os: 'darwin', cached: true, listing });
      const result = await probeBroll(deps, req);
      await new Promise((r) => setTimeout(r, 0));
      expect(result.ok).toBe(true);
    },
  );

  it('probes a non-HEIF file directly', async () => {
    const { deps, sips, probed } = setup({ head: jpegHead, os: 'win32' });
    const result = await probeBroll(deps, { ...req, path: '/in/p.jpg' });
    expect(sips).toHaveLength(0);
    expect(probed).toEqual(['/in/p.jpg']);
    expect(result.ok && result.value.path).toBe('/in/p.jpg');
  });

  it('a probe failure on a non-HEIF file is BROLL_UNSUPPORTED naming the file', async () => {
    const { deps } = setup({ head: jpegHead, os: 'darwin', probeOk: false });
    const result = await probeBroll(deps, { ...req, path: '/in/bad.jpg' });
    expect(!result.ok && result.error.code).toBe('BROLL_UNSUPPORTED');
    expect(!result.ok && result.error.message).toContain('/in/bad.jpg');
  });

  it('a sips failure leaves no cache entry, so the next call runs sips again', async () => {
    const { deps, sips, renamed, removed } = setup({
      head: heicHead,
      os: 'darwin',
      sipsFails: true,
    });
    const first = await probeBroll(deps, req);
    const second = await probeBroll(deps, req);
    expect(!first.ok && first.error.code).toBe('BROLL_UNSUPPORTED');
    expect(!second.ok && second.error.code).toBe('BROLL_UNSUPPORTED');
    expect(sips).toHaveLength(2);
    expect(renamed).toHaveLength(0);
    expect(removed).toHaveLength(2);
    expect(removed[0]).toMatch(/\.png\.\d+-[0-9a-f]{8}\.part$/);
  });
});

/** A real-shaped ffprobe still whose orientation tag is a rotation side-data entry. */
function rotatedStill(formatName: string): ProbeFacts {
  const json = JSON.stringify({
    streams: [
      {
        codec_type: 'video',
        codec_name: 'webp',
        width: 640,
        height: 360,
        pix_fmt: 'yuv420p',
        nb_frames: '1',
        side_data_list: [{ side_data_type: 'Display Matrix', rotation: -90 }],
      },
    ],
    format: { format_name: formatName, duration: '0.04' },
  });
  const parsed = parseProbeJson(json);
  if (!parsed.ok) throw new Error('bad fixture');
  return parsed.value;
}

describe('probeBroll stills with a rotation tag', () => {
  it.each(['webp_pipe', 'mov,mp4,m4a,3gp,3g2,mj2'])(
    'turns a %s still by its rotation, once',
    async (formatName) => {
      const { deps } = setup({
        head: jpegHead.slice(0, 2),
        os: 'linux',
        facts: rotatedStill(formatName),
      });
      const result = await probeBroll(deps, { ...req, path: '/in/p.webp' });
      expect(result).toEqual({
        ok: true,
        value: { kind: 'image', path: '/in/p.webp', width: 360, height: 640 },
      });
    },
  );
});

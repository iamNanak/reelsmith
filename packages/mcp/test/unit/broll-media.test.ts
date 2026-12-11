import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createFakeBrollProbe } from '../../src/adapters/fakes/fake-broll-probe.js';
import { brollMediaFor, brollMediaForRender } from '../../src/application/broll-media.js';
import type { BrollProbe } from '../../src/ports/broll-probe.port.js';
import type { FileFacts, FileInspector } from '../../src/ports/work-store.port.js';
import { examplePlan } from '../fixtures.js';

const PRIVACY_HINT = 'Open System Settings → Privacy & Security → Files and Folders';

/** Files by path; anything else is CLIP_NOT_FOUND. */
function inspector(files: Record<string, FileFacts | EngineError>) {
  const calls: string[] = [];
  const inspect = (path: string): Promise<Result<FileFacts, EngineError>> => {
    calls.push(path);
    const found = files[path];
    if (found === undefined) {
      return Promise.resolve(err(engineError('CLIP_NOT_FOUND', `There is no file at ${path}.`)));
    }
    return Promise.resolve('code' in found ? err(found) : ok(found));
  };
  const files_: FileInspector = {
    inspect,
    sha256: () => Promise.resolve(''),
    freeBytes: () => Promise.resolve(0),
  };
  return { files: files_, calls };
}

function counting(probe: BrollProbe) {
  const calls: string[] = [];
  return {
    calls,
    probe: {
      probe: (req: Parameters<BrollProbe['probe']>[0]) => {
        calls.push(req.path);
        return probe.probe(req);
      },
    } satisfies BrollProbe,
  };
}

const facts = (realPath: string, sizeBytes = 10): FileFacts => ({
  realPath,
  sizeBytes,
  mtimeMs: 1,
});

function planWith(paths: string[]): EditPlan {
  return examplePlan({
    broll: paths.map((path, i) => ({
      id: `pic-${String(i)}`,
      path,
      anchor: { startWord: i * 4, endWord: i * 4 + 3 },
      layout: 'card',
    })),
  });
}

describe('brollMediaFor', () => {
  it('probes each file at its real path and maps the facts by B-roll id', async () => {
    const { files } = inspector({ '/p/a.jpg': facts('/real/a.jpg') });
    const result = await brollMediaFor(
      { files, probe: createFakeBrollProbe() },
      planWith(['/p/a.jpg']),
    );
    expect(result).toEqual({
      media: { 'pic-0': { kind: 'image', path: '/real/a.jpg', width: 1080, height: 1920 } },
      issues: [],
    });
  });

  it('the same file twice → one inspect and one probe, and both items get its facts', async () => {
    const { files, calls } = inspector({ '/p/a.jpg': facts('/p/a.jpg') });
    const probe = counting(createFakeBrollProbe());
    const result = await brollMediaFor(
      { files, probe: probe.probe },
      planWith(['/p/a.jpg', '/p/a.jpg']),
    );
    expect(calls).toEqual(['/p/a.jpg']);
    expect(probe.calls).toEqual(['/p/a.jpg']);
    expect(Object.keys(result.media)).toEqual(['pic-0', 'pic-1']);
  });

  it("files a sandwich or grid's extra pictures under id#n, a missing one at its extraPaths entry", async () => {
    const { files } = inspector({ '/p/a.jpg': facts('/p/a.jpg'), '/p/b.jpg': facts('/p/b.jpg') });
    const plan = examplePlan({
      broll: [
        {
          id: 'g',
          path: '/p/a.jpg',
          extraPaths: ['/p/b.jpg', '/p/gone.jpg'],
          anchor: { startWord: 0, endWord: 3 },
          layout: 'grid',
        },
      ],
    });
    const result = await brollMediaFor({ files, probe: createFakeBrollProbe() }, plan);
    expect(Object.keys(result.media)).toEqual(['g', 'g#1']);
    expect(result.issues.map((i) => [i.code, i.path])).toEqual([
      ['BROLL_FILE_NOT_FOUND', 'broll[0].extraPaths[1]'],
    ]);
  });

  it('a missing picture → BROLL_FILE_NOT_FOUND at every item using that path', async () => {
    const { files } = inspector({});
    const result = await brollMediaFor(
      { files, probe: createFakeBrollProbe() },
      planWith(['/gone.jpg', '/gone.jpg']),
    );
    expect(result.issues.map((i) => [i.severity, i.code, i.path])).toEqual([
      ['error', 'BROLL_FILE_NOT_FOUND', 'broll[0].path'],
      ['error', 'BROLL_FILE_NOT_FOUND', 'broll[1].path'],
    ]);
    expect(result.issues[0]?.message).toContain('/gone.jpg');
    expect(result.media).toEqual({});
  });

  it('a folder or a privacy block → BROLL_NOT_READABLE, keeping the macOS hint, saying picture', async () => {
    const { files } = inspector({
      '/folder': engineError(
        'NOT_A_FILE',
        '/folder is a folder, not a video file.',
        'Pass the path of the clip itself.',
      ),
      '/locked.jpg': engineError(
        'CLIP_NOT_READABLE',
        'macOS did not let Reelsmith read /locked.jpg.',
        `${PRIVACY_HINT} and allow the app. Or move the clip to ~/Movies.`,
      ),
    });
    const result = await brollMediaFor(
      { files, probe: createFakeBrollProbe() },
      planWith(['/folder', '/locked.jpg']),
    );
    expect(result.issues.map((i) => [i.code, i.path])).toEqual([
      ['BROLL_NOT_READABLE', 'broll[0].path'],
      ['BROLL_NOT_READABLE', 'broll[1].path'],
    ]);
    expect(result.issues[0]).toMatchObject({
      message: 'B-roll picture /folder is a folder, not a picture.',
      hint: 'Pass the path of the picture file itself.',
    });
    expect(result.issues[1]).toMatchObject({
      message: 'macOS did not let Reelsmith read the B-roll picture /locked.jpg.',
      hint: 'Open System Settings → Privacy & Security → Files and Folders (or Full Disk Access) and allow the app that runs Reelsmith (Claude, Terminal, Codex…) to read that folder, then try again. Or move the picture to ~/Pictures.',
    });
  });

  it('a missing picture names the path and how to paste it', async () => {
    const { files } = inspector({});
    const [issue] = (
      await brollMediaFor({ files, probe: createFakeBrollProbe() }, planWith(['/gone.jpg']))
    ).issues;
    expect(issue).toMatchObject({
      message: 'There is no B-roll picture at /gone.jpg.',
      hint: 'Check the path; drag the picture into the chat to paste its exact path.',
    });
  });

  it('an unreadable file for another reason keeps the reason', async () => {
    const { files } = inspector({
      '/odd.jpg': engineError('CLIP_NOT_READABLE', 'Cannot read /odd.jpg: Error: EIO'),
    });
    const [issue] = (
      await brollMediaFor({ files, probe: createFakeBrollProbe() }, planWith(['/odd.jpg']))
    ).issues;
    expect(issue).toMatchObject({
      code: 'BROLL_NOT_READABLE',
      message: 'Cannot read the B-roll picture /odd.jpg: Cannot read /odd.jpg: Error: EIO',
    });
  });

  it("a probe failure is an error at the item's path with the engine's code and hint", async () => {
    const { files } = inspector({ '/p/a.heic': facts('/p/a.heic') });
    const result = await brollMediaFor(
      { files, probe: createFakeBrollProbe({ os: 'linux' }) },
      planWith(['/p/a.heic']),
    );
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'BROLL_HEIC_UNSUPPORTED',
        path: 'broll[0].path',
        hint: 'Save it as JPEG or PNG and use that file.',
      }),
    ]);
  });

  it('probes at most 4 files at a time, and still probes them all', async () => {
    const paths = Array.from({ length: 10 }, (_, i) => `/p/${String(i)}.jpg`);
    const { files } = inspector(Object.fromEntries(paths.map((path) => [path, facts(path)])));
    const fake = createFakeBrollProbe();
    let running = 0;
    let most = 0;
    const probe: BrollProbe = {
      probe: async (req) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return fake.probe(req);
      },
    };
    const result = await brollMediaFor({ files, probe }, planWith(paths));
    expect(Object.keys(result.media)).toHaveLength(10);
    expect(most).toBe(4);
  });

  it('a plan without broll inspects and probes nothing', async () => {
    const { files, calls } = inspector({});
    const probe = counting(createFakeBrollProbe());
    const result = await brollMediaFor({ files, probe: probe.probe }, examplePlan());
    expect(result).toEqual({ media: {}, issues: [] });
    expect([...calls, ...probe.calls]).toEqual([]);
  });
});

describe('brollMediaForRender', () => {
  it('the first error issue fails with its code; otherwise the media', async () => {
    const { files } = inspector({ '/p/a.jpg': facts('/p/a.jpg') });
    const deps = { files, probe: createFakeBrollProbe() };
    const good = await brollMediaForRender(deps, planWith(['/p/a.jpg']));
    expect(good.ok && Object.keys(good.value)).toEqual(['pic-0']);
    const bad = await brollMediaForRender(deps, planWith(['/p/a.jpg', '/gone.jpg']));
    expect(bad.ok ? undefined : bad.error).toMatchObject({ code: 'BROLL_FILE_NOT_FOUND' });
    expect(bad.ok ? '' : bad.error.message).toContain('broll[1].path');
  });

  it("passes the render's cancel signal to every probe", async () => {
    const { files } = inspector({ '/p/a.jpg': facts('/p/a.jpg'), '/p/b.jpg': facts('/p/b.jpg') });
    const fake = createFakeBrollProbe();
    const seen: (AbortSignal | undefined)[] = [];
    const probe: BrollProbe = {
      probe: (req) => {
        seen.push(req.signal);
        return fake.probe(req);
      },
    };
    const signal = new AbortController().signal;
    await brollMediaForRender({ files, probe }, planWith(['/p/a.jpg', '/p/b.jpg']), signal);
    expect(seen).toEqual([signal, signal]);
  });
});

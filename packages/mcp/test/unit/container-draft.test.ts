import { chmod, mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDraftInputs,
  draftEngineVersion,
  ENGINE_PACKAGE_DIRS,
} from '../../src/container-draft.js';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'reelsmith-draft-inputs-')));
});

afterEach(async () => {
  // A test may leave a folder unreadable; give it back before removing.
  await chmod(join(root, 'styles', 'mural'), 0o755).catch(() => undefined);
  await chmod(join(root, '@reelsmith', 'render', 'src'), 0o755).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

async function pkg(name: string, version: string): Promise<string> {
  const dir = join(root, name);
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name, version }));
  await writeFile(join(dir, 'src', 'index.ts'), 'export {};');
  return dir;
}

const later = new Date(2_000_000_000_000);

describe('draftEngineVersion', () => {
  it('starts with DRAFT_FORMAT and changes with a version, a source edit or a build', async () => {
    const dir = await pkg('@reelsmith/render', '1.0.0');
    const base = await draftEngineVersion([dir]);
    expect(base.startsWith('1|@reelsmith/render@1.0.0:')).toBe(true);
    expect(await draftEngineVersion([dir])).toBe(base);
    await utimes(join(dir, 'src', 'index.ts'), later, later);
    const edited = await draftEngineVersion([dir]);
    expect(edited).not.toBe(base);
    await mkdir(join(dir, 'dist'));
    await writeFile(join(dir, 'dist', 'index.js'), 'export {};');
    const built = await draftEngineVersion([dir]);
    expect(built).not.toBe(edited);
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.1' }));
    expect(await draftEngineVersion([dir])).not.toBe(built);
  });

  it('finds the real render, encode and viz packages', async () => {
    const version = await draftEngineVersion(ENGINE_PACKAGE_DIRS);
    expect(version).toMatch(/@reelsmith\/render@.*\|@reelsmith\/encode@.*\|@reelsmith\/viz@/);
  });
});

describe('createDraftInputs', () => {
  it('stamps a style folder and a shot list, and changes when they change', async () => {
    const stylesDir = join(root, 'styles');
    const workDir = join(root, '.work');
    await mkdir(join(stylesDir, 'mural'), { recursive: true });
    await writeFile(join(stylesDir, 'mural', 'captions.json'), '{}');
    const inputs = await createDraftInputs({ workDir, stylesDir, packageDirs: [] });
    const style = await inputs.styleStamp('mural');
    expect(style).not.toBe('none');
    await utimes(join(stylesDir, 'mural', 'captions.json'), later, later);
    expect(await inputs.styleStamp('mural')).not.toBe(style);
    expect(await inputs.styleStamp('../mural')).toBe('none');
    expect(await inputs.styleStamp('gone')).toBe('none');
    expect(await inputs.shotsStamp('an-1')).toBe('none');
    await mkdir(join(workDir, 'an-1'), { recursive: true });
    await writeFile(join(workDir, 'an-1', 'shots.json'), '{"shots":[]}');
    expect(await inputs.shotsStamp('an-1')).toMatch(/^12:/);
  });
  it("stamps a track's catalogue beat facts, 'none' for an unlisted one", async () => {
    const inputs = await createDraftInputs({
      workDir: root,
      stylesDir: join(root, 'styles'),
      packageDirs: [],
      musicBeats: (id) => (id === 'legend' ? '100:118:60000:1.48' : undefined),
    });
    expect(await inputs.beatsStamp('legend')).toBe('100:118:60000:1.48');
    expect(await inputs.beatsStamp('gone')).toBe('none');
  });

  it('stamps the music file and the bundled sounds for the audio', async () => {
    const stylesDir = join(root, 'styles');
    const soundsDir = join(root, 'sfx');
    await mkdir(join(stylesDir, 'mural'), { recursive: true });
    await mkdir(soundsDir);
    await writeFile(join(stylesDir, 'mural', 'broll.json'), '{}');
    await writeFile(join(soundsDir, 'click-1.wav'), 'x');
    const track = join(root, 'lofi.flac');
    await writeFile(track, 'music');
    const inputs = await createDraftInputs({
      workDir: root,
      stylesDir,
      packageDirs: [],
      soundsDir,
      musicPath: (id) => (id === 'lofi' ? track : undefined),
    });
    const ask = { musicTrackId: 'lofi' };
    const base = await inputs.soundsStamp(ask);
    expect(await inputs.soundsStamp(ask)).toBe(base);
    await utimes(track, later, later);
    const music = await inputs.soundsStamp(ask);
    expect(music).not.toBe(base);
    await writeFile(join(soundsDir, 'click-2.wav'), 'y');
    const sounds = await inputs.soundsStamp(ask);
    expect(sounds).not.toBe(music);
    // The style folder is stamped once per draft (styleStamp) and reused by the audio key.
    await utimes(join(stylesDir, 'mural', 'broll.json'), later, later);
    expect(await inputs.soundsStamp(ask)).toBe(sounds);
    expect(await inputs.soundsStamp({})).not.toBe(base);
  });

  // chmod cannot make a file unreadable on Windows (and root ignores it), so this runs on POSIX only.
  const posixUser = process.platform !== 'win32' && process.getuid?.() !== 0;
  it.skipIf(!posixUser)(
    'a file that cannot be read mid-walk is skipped, never an error',
    async () => {
      const stylesDir = join(root, 'styles');
      await mkdir(join(stylesDir, 'mural'), { recursive: true });
      await writeFile(join(stylesDir, 'mural', 'captions.json'), '{}');
      const dir = await pkg('@reelsmith/render', '1.0.0');
      // Listable but not searchable: readdir names the file, stat on it fails (EACCES).
      await chmod(join(stylesDir, 'mural'), 0o444);
      await chmod(join(dir, 'src'), 0o444);
      const inputs = await createDraftInputs({ workDir: root, stylesDir, packageDirs: [dir] });
      expect(inputs.engine.startsWith('1|@reelsmith/render@1.0.0:')).toBe(true);
      await expect(inputs.styleStamp('mural')).resolves.toBe('none');
    },
  );
});

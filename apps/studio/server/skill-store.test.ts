import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBridge } from './bridge.js';
import { MARKER, createSkillStore, parseCatalog } from './skill-store.js';
import { createWorkFiles } from './work-files.js';

let repo = '';
let home = '';
let server: Server | undefined;

const entry = (id: string, dir: string) => ({
  id,
  name: id,
  blurb: 'b',
  license: 'MIT',
  source: 'https://example.com',
  dir,
});

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'skills-repo-'));
  home = await mkdtemp(join(tmpdir(), 'skills-home-'));
  await mkdir(join(repo, 'skill-store', 'poster', 'scripts', '__pycache__'), { recursive: true });
  await writeFile(join(repo, 'skill-store', 'poster', 'SKILL.md'), '---\nname: poster\n---\n');
  await writeFile(join(repo, 'skill-store', 'poster', 'scripts', 'seed.py'), 'print(1)\n');
  await writeFile(join(repo, 'skill-store', 'poster', 'scripts', '__pycache__', 'x.pyc'), '');
  await writeFile(
    join(repo, 'skill-store', 'catalog.json'),
    JSON.stringify({ skills: [entry('poster', 'skill-store/poster')] }),
  );
});

afterEach(() => {
  server?.close();
  server = undefined;
});

const store = () =>
  createSkillStore({ repoRoot: repo, home, now: () => new Date('2026-12-18T00:00:00Z') });

describe('parseCatalog', () => {
  it('drops entries with a bad id or a folder outside the repo', () => {
    const raw = {
      skills: [
        entry('ok', 'skill-store/ok'),
        entry('../x', 'skill-store/x'),
        entry('out', '../elsewhere'),
        entry('root', '.'),
        { id: 'half' },
      ],
    };
    expect(parseCatalog(raw, repo).map((e) => e.id)).toEqual(['ok']);
    expect(parseCatalog(null, repo)).toEqual([]);
  });
});

describe('skill store', () => {
  it('adds a skill with its marker and without cache files, then removes it', async () => {
    const s = store();
    expect(await s.add('poster', 'claude')).toBe('installed');
    const dest = join(home, '.claude', 'skills', 'poster');
    expect(await readFile(join(dest, 'SKILL.md'), 'utf8')).toContain('name: poster');
    expect(await readdir(join(dest, 'scripts'))).toEqual(['seed.py']);
    const marker = JSON.parse(await readFile(join(dest, MARKER), 'utf8')) as unknown;
    expect(marker).toEqual({ id: 'poster', installedAt: '2026-12-18T00:00:00.000Z' });
    const [view] = await s.list();
    expect(view?.status).toEqual({ claude: 'installed', codex: 'absent', opencode: 'absent' });
    expect(view).not.toHaveProperty('dir');
    expect(await s.remove('poster', 'claude')).toBe('absent');
    expect((await s.list())[0]?.status.claude).toBe('absent');
  });

  it('installs into each agent folder', async () => {
    const s = store();
    await s.add('poster', 'codex');
    await s.add('poster', 'opencode');
    await readFile(join(home, '.codex', 'skills', 'poster', 'SKILL.md'));
    await readFile(join(home, '.config', 'opencode', 'skills', 'poster', 'SKILL.md'));
  });

  it('never touches a folder of the same name it did not make', async () => {
    const own = join(home, '.claude', 'skills', 'poster');
    await mkdir(own, { recursive: true });
    await writeFile(join(own, 'SKILL.md'), 'mine');
    const s = store();
    expect((await s.list())[0]?.status.claude).toBe('taken');
    await expect(s.add('poster', 'claude')).rejects.toMatchObject({ status: 409 });
    await expect(s.remove('poster', 'claude')).rejects.toMatchObject({ status: 409 });
    expect(await readFile(join(own, 'SKILL.md'), 'utf8')).toBe('mine');
  });

  it('rejects an unknown skill', async () => {
    await expect(store().add('nope', 'claude')).rejects.toMatchObject({ status: 400 });
  });
});

describe('skill routes', () => {
  async function start() {
    const tools = { call: () => Promise.reject(new Error('no tools')) };
    const bridge = createBridge({
      tools,
      files: createWorkFiles(home),
      pollMs: 1,
      skills: store(),
    });
    server = createServer((req, res) => void bridge(req, res));
    await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  }
  const post = (url: string, body: unknown) =>
    fetch(url, { method: 'POST', body: JSON.stringify(body) });

  it('lists, adds and removes over HTTP', async () => {
    const base = await start();
    const added = await post(`${base}/api/skills/add`, { id: 'poster', agent: 'claude' });
    expect(await added.json()).toEqual({ ok: true, id: 'poster', status: 'installed' });
    const list = (await (await fetch(`${base}/api/skills`)).json()) as {
      skills: { id: string; status: Record<string, string> }[];
    };
    expect(list.skills[0]?.status['claude']).toBe('installed');
    const removed = await post(`${base}/api/skills/remove`, { id: 'poster', agent: 'claude' });
    expect(await removed.json()).toEqual({ ok: true, id: 'poster', status: 'absent' });
  });

  it('answers 400 for an unknown agent', async () => {
    const base = await start();
    const res = await post(`${base}/api/skills/add`, { id: 'poster', agent: 'cursor' });
    expect(res.status).toBe(400);
  });
});

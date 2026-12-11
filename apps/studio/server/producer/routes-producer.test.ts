import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditAgent } from './edit-agent.port.js';
import { fakeTools, makeHome, postJson, startProducer } from './test-harness.js';

let home = '';
let server: Server | undefined;

beforeEach(async () => {
  home = await makeHome();
});
afterEach(() => {
  server?.close();
});

const ids = { analysisId: 'an-1', planId: 'pl-abc' };
const sounds = { sounds: [{ id: 'whoosh', title: 'Whoosh' }], musicTracks: [] };

async function start(replies: Parameters<typeof fakeTools>[0], agent?: EditAgent) {
  const fake = fakeTools({ list_assets: [{ structured: sounds }], ...replies });
  const started = await startProducer({
    home,
    tools: fake.tools,
    ...(agent === undefined ? {} : { agent }),
  });
  server = started.server;
  return { ...fake, base: started.base };
}

describe('comment to edit', () => {
  it('turns "cut this" into one revise step named by the comment, and returns the new plan', async () => {
    const { base, calls } = await start({ revise: [{ structured: { planId: 'pl-def' } }] });
    const body = await postJson(`${base}/api/comment`, {
      ...ids,
      comment: 'cut this',
      target: { kind: 'words', startWord: 3, endWord: 4 },
    });
    expect(body).toMatchObject({ ok: true, planId: 'pl-def', source: 'rules', understood: true });
    expect(body['plan']).toMatchObject({ cuts: [] });
    expect(calls.find((c) => c.name === 'revise')?.args).toEqual({
      planId: 'pl-abc',
      description: 'cut this',
      commands: [
        {
          op: 'add_cut',
          cut: { id: 'cut-1', range: { startMs: 1250, endMs: 1800 }, reason: 'manual' },
        },
      ],
    });
  });

  it('adds a whoosh from the library sounds at the commented words', async () => {
    const { base, calls } = await start({ revise: [{ structured: { planId: 'pl-def' } }] });
    await postJson(`${base}/api/comment`, {
      ...ids,
      comment: 'add a whoosh here',
      target: { kind: 'words', startWord: 5, endWord: 5 },
    });
    expect(calls.find((c) => c.name === 'revise')?.args['commands']).toEqual([
      { op: 'add_sfx', sfx: { id: 'sfx-1', trackId: 'whoosh', atMs: 1700 } },
    ]);
  });

  it('says what it understands, without calling revise, when the comment is unclear', async () => {
    const { base, calls } = await start({});
    const body = await postJson(`${base}/api/comment`, {
      ...ids,
      comment: 'vibes',
      target: { kind: 'words', startWord: 0, endWord: 0 },
    });
    expect(body).toMatchObject({ ok: false, understood: false });
    expect(String(body['message'])).toContain('cut this');
    expect(calls.some((c) => c.name === 'revise')).toBe(false);
  });

  it('shows revise’s issues inline when it rejects the commands', async () => {
    const issues = [
      { severity: 'error', code: 'INVALID_COMMAND', path: 'commands[0]', message: 'bad' },
    ];
    const { base } = await start({ revise: [{ isError: true, structured: { issues } }] });
    const body = await postJson(`${base}/api/comment`, {
      ...ids,
      comment: 'emphasise',
      target: { kind: 'words', startWord: 0, endWord: 0 },
    });
    expect(body).toMatchObject({ ok: false, issues });
  });

  it('refuses an agent’s commands with unknown ops before revise sees them', async () => {
    const agent: EditAgent = {
      name: 'model',
      propose: () =>
        Promise.resolve({ kind: 'edit', commands: [{ op: 'explode' }], source: 'claude' }),
    };
    const { base, calls } = await start({}, agent);
    const body = await postJson(`${base}/api/comment`, {
      ...ids,
      comment: 'anything',
      target: { kind: 'item', path: 'visuals[0]', startMs: 0, endMs: 500 },
    });
    expect(body).toMatchObject({ ok: false, issues: [{ path: 'commands[0].op' }] });
    expect(calls.some((c) => c.name === 'revise')).toBe(false);
  });

  it('answers 400 for a malformed target', async () => {
    const { base } = await start({});
    const body = await postJson(`${base}/api/comment`, {
      ...ids,
      comment: 'cut',
      target: { kind: 'words' },
    });
    expect(body['status']).toBe(400);
  });
});

describe('named versions', () => {
  it('saves and lists versions with their thumbnail', async () => {
    const { base } = await start({});
    const thumb = 'data:image/jpeg;base64,AAAA';
    await postJson(`${base}/api/versions`, { ...ids, name: 'v1 – plain', thumb });
    const saved = await postJson(`${base}/api/versions`, { ...ids, planId: 'pl-def', name: 'v2' });
    expect(saved['versions']).toMatchObject([
      { id: 'v-1', name: 'v1 – plain', thumb },
      { id: 'v-2', planId: 'pl-def' },
    ]);
    const listed = (await (await fetch(`${base}/api/versions/an-1`)).json()) as {
      versions: unknown[];
    };
    expect(listed.versions).toHaveLength(2);
  });

  it('restores a version as a new revise step that turns the current plan back into it', async () => {
    const { base, calls } = await start({ revise: [{ structured: { planId: 'pl-def' } }] });
    await postJson(`${base}/api/versions`, { ...ids, planId: 'pl-def', name: 'v1 – before cuts' });
    const body = await postJson(`${base}/api/versions/restore`, { ...ids, versionId: 'v-1' });
    expect(body).toMatchObject({ ok: true, planId: 'pl-def', exact: true, unrestorable: [] });
    const revise = calls.find((c) => c.name === 'revise')?.args;
    expect(revise?.['description']).toBe('Restore “v1 – before cuts”');
    expect(revise?.['commands']).toEqual(
      expect.arrayContaining([
        { op: 'remove_cut', id: 'cut-um' },
        { op: 'set_caption_emphasis', word: 18, emphasized: false },
        { op: 'clear_caption_override', word: 11 },
      ]),
    );
  });

  it('restoring the version you are on changes nothing', async () => {
    const { base, calls } = await start({});
    await postJson(`${base}/api/versions`, { ...ids, name: 'now' });
    const body = await postJson(`${base}/api/versions/restore`, { ...ids, versionId: 'v-1' });
    expect(body).toMatchObject({ ok: true, unchanged: true });
    expect(calls.some((c) => c.name === 'revise')).toBe(false);
  });
});

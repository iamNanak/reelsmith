import type { TranscriptWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { directBroll, type DirectorInput } from './broll-director.js';
import { cadenceLeft, resolveCadence } from './director-cadence.js';
import { directorLines } from './director-lines.js';
import { BROLL_ROUTES } from './director-types.js';
import { TALKING_HEAD_LIMITS } from './limit-kit.js';

/** One word every 400 ms, with a 600 ms pause after each sentence. */
function spoken(text: string): TranscriptWord[] {
  let at = 0;
  return text.split(' ').map((word, i) => {
    const range = { startMs: at, endMs: at + 350 };
    at += /[.!?]$/u.test(word) ? 1_000 : 400;
    return { i, text: word, range, confidence: 0.9, filler: false };
  });
}

const SCRIPT = spoken(
  [
    'This changes how films get made.',
    'It is called Sanxingdui, a feature from Bona Film Group.',
    'And Vidu claims it is the first film with an AI cast to earn a permit.',
    'No digital replicas of real performers either.',
    'But here is the thing, the company grades its own homework.',
    'A permit proves it is allowed in cinemas.',
    'Every continuity slip, every light that shifts, every lens that changes, all of it shows.',
    'Even the new preview leans on up to 15 image references.',
    'Consistency is still the fight here.',
    'Send this to a friend who thinks it is solved.',
  ].join(' '),
);

function direct(overrides: Partial<DirectorInput> = {}) {
  const last = SCRIPT.at(-1)?.range.endMs ?? 0;
  return directBroll({
    words: SCRIPT,
    durationMs: last + 500,
    moments: [],
    emphasis: new Set(),
    replace: [],
    cadence: resolveCadence('reel'),
    routes: new Set(BROLL_ROUTES.filter((r) => r !== 'generate')),
    ...overrides,
  });
}

const beat = (r: ReturnType<typeof direct>, start: string) => {
  const found = r.beats.find((b) => b.text.startsWith(start));
  if (found === undefined) throw new Error(`no beat "${start}"`);
  return found;
};

describe('directorLines', () => {
  it('cuts at sentence ends and keeps transcript indexes and output times', () => {
    const lines = directorLines(SCRIPT);
    expect(lines).toHaveLength(10);
    expect(lines[1]).toMatchObject({ id: 'b2', startWord: 6 });
    expect(lines[1]?.text).toMatch(/^It is called/u);
    expect(lines[1]?.startMs).toBe(SCRIPT[6]?.range.startMs);
  });
});

describe('directBroll', () => {
  it('shows the later of two things in a line, its new information', () => {
    const line = beat(direct(), 'A permit proves');
    const stock = [line.idea, ...(line.alternatives ?? [])].find((i) => i?.route === 'stock');
    expect(stock?.query).toBe('cinemas');
  });

  it('opens and closes on the speaker', () => {
    const r = direct();
    expect(r.beats[0]?.treatment).toBe('speaker');
    expect(r.beats.at(-1)?.treatment).toBe('speaker');
    expect(r.beats.at(-1)?.why).toMatch(/close/u);
  });

  it('routes a claim with a name to a receipt card that needs a real URL', () => {
    const b = beat(direct(), 'And Vidu claims');
    expect(b.idea).toMatchObject({
      route: 'receipt',
      treatment: 'cover',
      template: 'receipt-card',
    });
    expect(b.idea?.data).toBeUndefined();
    expect(b.idea?.needs).toMatch(/public URL/u);
  });

  it("builds a list only from the speaker's own words", () => {
    const b = beat(direct(), 'Every continuity');
    expect(b.idea?.template).toBe('short-list');
    expect(b.idea?.data).toEqual({
      items: ['continuity slip', 'light that shifts', 'lens that changes'],
    });
    expect(b.idea?.timing.kind).toBe('lead');
  });

  it('counts a spoken number up on its word, labelled with the words after it', () => {
    const b = beat(direct(), 'Even the new');
    expect(b.idea).toMatchObject({
      template: 'stat-counter',
      treatment: 'overlay',
      data: { value: 15, label: 'image references' },
    });
    expect(b.idea?.timing).toMatchObject({
      kind: 'sync',
      word: SCRIPT.find((w) => w.text === '15')?.i,
    });
  });

  it('keeps a denial as its words and an opinion on the speaker', () => {
    const denial = beat(direct({ cadence: resolveCadence('dense') }), 'No digital');
    expect(denial.idea?.data).toEqual({ word: 'No digital replicas' });
    const opinion = beat(direct(), 'But here is');
    expect(opinion.idea?.route ?? 'speaker').not.toBe('stock');
  });

  it('never picks generate, and drops routes that are not allowed', () => {
    const r = direct({ routes: new Set(['own-graphic']) });
    const routes = r.beats.flatMap((b) => (b.idea === undefined ? [] : [b.idea.route]));
    expect(new Set(routes)).toEqual(new Set(['own-graphic']));
    expect(direct().beats.some((b) => b.idea?.route === 'generate')).toBe(false);
  });

  it('never puts two covers back to back and never leaves a sliver of speaker', () => {
    const r = direct({ cadence: resolveCadence('dense') });
    const codes = r.issues.map((i) => i.code);
    expect(codes).not.toContain('COVERS_BACK_TO_BACK');
    expect(codes).not.toContain('SPEAKER_FLICKER');
    expect(codes).not.toContain('ANCHOR_INSIDE_WORD');
  });

  it('keeps the default cadence within the talking-head limits; dense may go past them', () => {
    const durationMs = (SCRIPT.at(-1)?.range.endMs ?? 0) + 500;
    const scenes = (r: ReturnType<typeof direct>) => r.beats.filter((b) => b.idea !== undefined);
    for (const name of ['reel', 'calm'] as const) {
      const r = direct({ cadence: resolveCadence(name) });
      expect(scenes(r).length, name).toBeLessThanOrEqual(TALKING_HEAD_LIMITS.maxInserts);
      expect(r.shares.coverMs / durationMs, name).toBeLessThanOrEqual(
        TALKING_HEAD_LIMITS.maxFullScreenShare,
      );
      expect(
        r.issues.map((i) => i.code),
        name,
      ).not.toContain('SPEAKER_TOO_LONG');
    }
    expect(scenes(direct({ cadence: resolveCadence('dense') })).length).toBeGreaterThan(3);
  });

  it("keeps splits and overlays off the plan's featured cue words; a cover may run over one", () => {
    const at = (word: string) => SCRIPT.findIndex((w) => w.text.replace(/\W/gu, '') === word);
    // Without cues a key-word overlay sits on "replicas" and a stat-counter on "15".
    const cues = [at('permit'), at('replicas'), at('15')].map((i) => ({
      startWord: i,
      endWord: i,
    }));
    const range = (i: number) => SCRIPT[i]?.range ?? { startMs: 0, endMs: 0 };
    for (const name of ['reel', 'dense'] as const) {
      const r = direct({ cadence: resolveCadence(name), cues });
      // An overlay with no room beside the face becomes a split, which hides the cue.
      const hiding = r.beats.flatMap((b) =>
        b.idea === undefined || b.idea.treatment === 'cover' ? [] : [b.idea],
      );
      expect(hiding.length, name).toBeGreaterThan(0);
      for (const idea of hiding) {
        const from = range(idea.startWord).startMs - 200;
        const to = range(idea.endWord).endMs + 800;
        for (const cue of cues) {
          const c = range(cue.startWord);
          const clear = to + 600 <= c.startMs || c.endMs + 600 <= from;
          expect(clear, `${name} ${idea.template} ${String(idea.startWord)}`).toBe(true);
        }
      }
    }
  });

  it("counts the plan's own visuals toward the scene limit", () => {
    const left = cadenceLeft(resolveCadence('reel'), 2);
    expect(left.maxScenes).toBe(1);
    const r = direct({ cadence: left });
    expect(r.beats.filter((b) => b.idea !== undefined)).toHaveLength(1);
    expect(cadenceLeft(resolveCadence('reel'), 5).maxScenes).toBe(0);
  });

  it('covers less with the calm cadence than with the dense one', () => {
    const calm = direct({ cadence: resolveCadence('calm') }).shares;
    const dense = direct({ cadence: resolveCadence('dense') }).shares;
    expect(calm.speakerMs).toBeGreaterThan(dense.speakerMs);
  });

  it('shows captions.replace spellings', () => {
    const words = spoken(
      'Hello there my good friends of the show. The tool VDU claims a big first today. Bye now friends. See you.',
    );
    const r = direct({
      words,
      durationMs: 12_000,
      replace: [{ from: 'VDU', to: 'Vidu' }],
      cadence: resolveCadence('dense'),
    });
    expect(beat(r, 'The tool').idea?.query).toMatch(/^Vidu/u);
  });
});

describe('documentary cadence', () => {
  const doc = () => direct({ cadence: resolveCadence('documentary') });

  it('cuts lines into beats of about 3 s, a short sentence tail kept with its beat', () => {
    const lines = directorLines(SCRIPT, { maxMs: 3_000 });
    expect(lines.length).toBeGreaterThan(directorLines(SCRIPT).length);
    for (const line of lines) expect(line.endMs - line.startMs).toBeLessThanOrEqual(4_000);
    // "a permit." is under a second: it stays with "film with an AI cast to earn".
    expect(lines.find((l) => l.text.endsWith('a permit.'))?.text).toMatch(/^film with/u);
  });

  it('covers about 85–90 % of the reel and keeps the plain frame to the close', () => {
    const r = doc();
    const total = r.shares.coverMs + r.shares.stageMs + r.shares.overlayMs;
    const duration = total + r.shares.speakerMs;
    expect(total / duration).toBeGreaterThan(0.75);
    const plain = r.beats.filter((b) => b.treatment === 'speaker');
    expect(plain.map((b) => b.why)).toEqual([expect.stringMatching(/close/u)]);
  });

  it('opens on a split: the strongest picture on top, its shot changing by 2 s', () => {
    const [first, second] = doc().beats;
    expect(first).toMatchObject({
      treatment: 'split',
      idea: { template: 'photo', layout: 'split' },
    });
    expect(second?.startMs ?? Infinity).toBeLessThanOrEqual(2_000);
  });

  it('never shows the same picture twice', () => {
    const queries = doc()
      .beats.filter((b) => b.idea?.template === 'photo')
      .map((b) => b.idea?.query ?? b.idea?.onScreen);
    expect(new Set(queries).size).toBe(queries.length);
  });

  it('puts cards on stages above the speaker, pictures full screen, and the rest on plain stages', () => {
    const r = doc();
    for (const b of r.beats) {
      if (b.idea?.template === 'photo' && b !== r.beats[0]) expect(b.treatment).toBe('cover');
      if (b.treatment === 'stage' && b.idea !== undefined)
        expect(b.idea.layout).toBe('behind-speaker');
      if (b.treatment === 'stage') expect(b.stage?.scale).toBeGreaterThan(0.3);
    }
    const receipt = r.beats.find((b) => b.idea?.template === 'receipt-card');
    expect(receipt).toMatchObject({
      treatment: 'stage',
      stage: { position: 'center', scale: 0.6 },
    });
    expect(r.beats.some((b) => b.treatment === 'stage' && b.idea === undefined)).toBe(true);
  });

  it('moves the speaker between plain stages and never warns about covers meeting', () => {
    const r = doc();
    const plain = r.beats.filter((b) => b.treatment === 'stage' && b.idea === undefined);
    const places = new Set(plain.map((b) => b.stage?.position));
    expect(places.size).toBeGreaterThan(1);
    expect(r.issues.map((i) => i.code)).not.toContain('COVERS_BACK_TO_BACK');
  });

  it('keeps a line the plan already shows something on plain', () => {
    const r = direct({
      cadence: resolveCadence('documentary'),
      avoid: [{ startWord: 30, endWord: 33 }],
    });
    const hit = r.beats.find((b) => b.startWord <= 33 && b.endWord >= 30);
    expect(hit?.treatment).toBe('speaker');
    expect(hit?.why).toMatch(/already/u);
  });

  it('leaves the other presets as they were', () => {
    expect(resolveCadence('reel').stages).toBeUndefined();
    expect(direct().beats.some((b) => b.treatment === 'stage')).toBe(false);
  });
});

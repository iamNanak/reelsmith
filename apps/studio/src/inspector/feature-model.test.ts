import { parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import planJson from '../../../../docs/examples/billboard-plan.json';
import {
  approvals,
  chosenPicks,
  defaultDecisions,
  parseChat,
  parseSourceLabel,
  stageCommands,
  type DirectorPlan,
  type DirectorState,
} from './broll-state.js';
import {
  acceptEdit,
  autoItems,
  idInLabel,
  kitCategories,
  levelWords,
  receiptSlot,
  removeAutoEdit,
  suggestions,
  termOf,
  tightenEdit,
  withOverride,
  wordList,
  type CutNotes,
} from './feature-model.js';

const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan must parse');
const plan: EditPlan = parsed.value;

const idea = (route: string, extra: Record<string, unknown> = {}) => ({
  route,
  treatment: 'cover',
  template: 't',
  layout: 'full-screen',
  startWord: 0,
  endWord: 1,
  onScreen: 'x',
  why: 'y',
  ...extra,
});

const directorPlan: DirectorPlan = {
  planBrollId: 'bp-1',
  issues: [],
  beats: [
    {
      id: 'b1',
      startWord: 0,
      endWord: 2,
      startMs: 0,
      endMs: 900,
      text: 'a',
      treatment: 'speaker',
      why: 'open',
    },
    {
      id: 'b2',
      startWord: 3,
      endWord: 5,
      startMs: 900,
      endMs: 2000,
      text: 'b',
      treatment: 'cover',
      why: 'w',
      idea: idea('stock'),
    },
    {
      id: 'b3',
      startWord: 6,
      endWord: 9,
      startMs: 2000,
      endMs: 3000,
      text: 'c',
      treatment: 'cover',
      why: 'w',
      idea: idea('receipt', { needs: 'a url' }),
    },
    {
      id: 'b10',
      startWord: 10,
      endWord: 12,
      startMs: 3000,
      endMs: 4000,
      text: 'd',
      treatment: 'overlay',
      why: 'w',
      idea: idea('own-graphic'),
      alternatives: [idea('receipt')],
    },
  ],
};

function state(): DirectorState {
  return {
    cadence: 'reel',
    plan: directorPlan,
    decision: defaultDecisions(directorPlan),
    urls: new Map(),
    chats: new Map(),
    chosen: new Map(),
    placed: [],
  };
}

describe('B-roll director', () => {
  it('approves ready beats, skips ones that still need something, never the speaker', () => {
    expect([...defaultDecisions(directorPlan)]).toEqual([
      ['b2', 'approve'],
      ['b3', 'skip'],
      ['b10', 'approve'],
    ]);
  });

  it('sends the link or the pasted chat with an approved receipt beat', () => {
    const s = state();
    s.decision.set('b3', 'approve');
    s.urls.set('b3', ' https://example.com/post ');
    s.chats.set('b10', 'Ana: it shipped\nplain line');
    expect(approvals(s)).toEqual([
      { id: 'b2' },
      { id: 'b3', url: 'https://example.com/post' },
      {
        id: 'b10',
        chat: { messages: [{ author: 'Ana', text: 'it shipped' }, { text: 'plain line' }] },
      },
    ]);
  });

  it('reads the beat and candidate from a preview label, not confusing b1 with b10', () => {
    expect(parseSourceLabel('b10a. openverse:abc')).toEqual({ beat: 'b10', id: 'openverse:abc' });
    expect(parseSourceLabel('1a. Mask (openverse:x)')).toBeUndefined();
    expect(parseChat('\n\n')).toEqual([]);
  });

  it('adds the documentary stages of beats not skipped', () => {
    const stage = (beat: string) => ({
      id: `stage-${beat}`,
      anchor: { startWord: 1, endWord: 2 },
    });
    const s = {
      ...state(),
      plan: { ...directorPlan, stages: [stage('b2'), stage('b3'), stage('b7')] },
    };
    expect(stageCommands(s).map((c) => c.stage.id)).toEqual(['stage-b2', 'stage-b7']);
    expect(stageCommands(state())).toEqual([]);
  });

  it('swaps the picked picture into source_broll picks', () => {
    const s = state();
    s.sourced = {
      beats: [
        {
          id: 'b2',
          route: 'stock',
          status: 'pick',
          candidates: [
            { id: 'ov:1', title: 'a', licence: 'CC0' },
            { id: 'ov:2', title: 'b', licence: 'CC0' },
          ],
        },
      ],
      commands: [],
      picks: [{ id: 'ov:1', startWord: 3, endWord: 5, layout: 'full-screen' }],
      images: [],
    };
    s.chosen.set('b2', 'ov:2');
    expect(chosenPicks(s)).toEqual([
      { id: 'ov:2', startWord: 3, endWord: 5, layout: 'full-screen' },
    ]);
  });

  it('finds the receipt slot near the selection, else the first, with its alternative', () => {
    expect(receiptSlot(directorPlan, 11)).toEqual({ id: 'b10', alt: 1 });
    expect(receiptSlot(directorPlan, undefined)).toEqual({ id: 'b3' });
    expect(
      receiptSlot({ ...directorPlan, beats: directorPlan.beats.slice(0, 2) }, 0),
    ).toBeUndefined();
  });

  it('reads the candidate id from a find_broll label', () => {
    expect(idInLabel('1a. Bronze mask (openverse:9f2)')).toBe('openverse:9f2');
    expect(idInLabel('no id here')).toBe('');
  });
});

describe('retakes and pace cuts', () => {
  const notes: CutNotes = {
    takes: [
      {
        reason: 'kept the last of 2 takes: fluent',
        attempts: [
          { range: { startMs: 100, endMs: 900 }, text: 'one', flaws: ['restart'], kept: false },
          { range: { startMs: 1000, endMs: 1800 }, text: 'one', flaws: [], kept: true },
        ],
      },
    ],
    restarts: [
      { atMs: 4000, text: 'so so', cut: { startMs: 4000, endMs: 4300 } },
      { atMs: 5000, text: 'x' },
    ],
    tighten: [{ id: 'pace-1', range: { startMs: 5200, endMs: 5600 }, reason: 'dead-air' }],
  };

  it('lists each dropped take and restart with its plain reason', () => {
    expect(suggestions(notes)).toEqual([
      {
        range: { startMs: 100, endMs: 900 },
        text: 'one',
        why: 'kept the last of 2 takes: fluent (this take: restart)',
      },
      { range: { startMs: 4000, endMs: 4300 }, text: 'so so', why: 'started the sentence again' },
    ]);
  });

  it('accepts a retake as one add_cut with a fresh id', () => {
    const [first] = suggestions(notes);
    if (first === undefined) throw new Error('no suggestion');
    expect(acceptEdit(plan, first).commands).toEqual([
      {
        op: 'add_cut',
        cut: { id: 'retake-1', range: { startMs: 100, endMs: 900 }, reason: 'retake' },
      },
    ]);
  });

  it('tightens only pauses no cut covers, and keeps them again', () => {
    const pause = {
      id: 'pace-1',
      range: { startMs: 5200, endMs: 5600 },
      reason: 'dead-air' as const,
    };
    expect(tightenEdit(plan, [pause], true)).toBeUndefined();
    const free = { ...pause, range: { startMs: 200, endMs: 500 } };
    expect(tightenEdit(plan, [free], true)?.commands).toHaveLength(1);
    const withPause = { ...plan, cuts: [...plan.cuts, free] };
    expect(tightenEdit(withPause, [free], false)?.commands).toEqual([
      { op: 'remove_cut', id: 'pace-1' },
    ]);
  });
});

describe('auto motion', () => {
  it('removes only the auto- moves and sounds, in one step', () => {
    const withAuto: EditPlan = {
      ...plan,
      camera: {
        moves: [
          {
            id: 'auto-zoom-1',
            kind: 'zoom',
            range: { startMs: 0, endMs: 900 },
            target: 'face',
            scale: 1.1,
          },
          {
            id: 'cam-1',
            kind: 'zoom',
            range: { startMs: 1000, endMs: 1900 },
            target: 'face',
            scale: 1.1,
          },
        ],
      },
      audio: {
        ...plan.audio,
        sfx: [{ id: 'auto-sfx-1', trackId: 'whoosh-1', atMs: 10, gainDb: -6 }],
      },
    };
    expect(autoItems(withAuto)).toEqual({ moves: ['auto-zoom-1'], sounds: ['auto-sfx-1'] });
    expect(removeAutoEdit(withAuto)?.commands).toEqual([
      { op: 'remove_camera_move', id: 'auto-zoom-1' },
      { op: 'remove_sfx', id: 'auto-sfx-1' },
    ]);
    expect(removeAutoEdit(plan)).toBeUndefined();
  });
});

describe('form rules', () => {
  it('splits censor words and brand words the way the tools want them', () => {
    expect(wordList('act*, darn  heck,')).toEqual(['act*', 'darn', 'heck']);
    expect(termOf(' Reelsmith ', 'real smith, reel smith')).toEqual({
      term: 'Reelsmith',
      soundsLike: ['real smith', 'reel smith'],
    });
    expect(termOf('  ', 'x')).toBeUndefined();
  });

  it('keeps one emoji choice per word', () => {
    const list = withOverride([{ word: 4, emoji: '🔥' }], { word: 2, emoji: null });
    expect(withOverride(list, { word: 4, emoji: '💯' })).toEqual([
      { word: 2, emoji: null },
      { word: 4, emoji: '💯' },
    ]);
  });

  it('groups the kit by category and names levels in words', () => {
    const sounds = [
      { category: 'whoosh' },
      { category: 'pop' },
      { category: 'whoosh' },
      { category: 'pop', aliasOf: 'pop-1' },
      {},
    ];
    expect(kitCategories(sounds)).toEqual(['whoosh', 'pop']);
    expect([0, -6, -12, -24].map(levelWords)).toEqual(['loud', 'normal', 'soft', 'barely there']);
  });
});

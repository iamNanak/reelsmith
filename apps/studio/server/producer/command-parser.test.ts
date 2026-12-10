import { AnalysisSchema, parseEditPlan, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import analysisJson from '../../../../docs/examples/billboard-analysis.json';
import planJson from '../../../../docs/examples/billboard-plan.json';
import { parseComment } from './command-parser.js';
import type { AgentAnswer, CommentContext, CommentTarget } from './edit-agent.port.js';

const words = AnalysisSchema.parse(analysisJson).transcript.words;
const parsed = parseEditPlan(planJson);
if (!parsed.ok) throw new Error('example plan must parse');
const plan: EditPlan = parsed.value;

const sounds = [
  { id: 'whoosh', title: 'Whoosh' },
  { id: 'pop', title: 'Pop' },
];

function ask(comment: string, target: CommentTarget, p: EditPlan = plan): AgentAnswer {
  const ctx: CommentContext = { comment, target, plan: p, words, sounds, captionSizePx: 88 };
  return parseComment(ctx);
}

const word = (i: number, j = i): CommentTarget => ({ kind: 'words', startWord: i, endWord: j });
const item = (path: string, startMs = 0, endMs = 500): CommentTarget => ({
  kind: 'item',
  path,
  startMs,
  endMs,
});

function commands(answer: AgentAnswer) {
  if (answer.kind !== 'edit') throw new Error(`expected an edit, got: ${answer.message}`);
  return answer.commands;
}

describe('comment rules on words', () => {
  it('"cut this" cuts the selected words, and refuses when they are already cut', () => {
    expect(commands(ask('cut this', word(3, 4)))).toEqual([
      {
        op: 'add_cut',
        cut: { id: 'cut-1', range: { startMs: 1250, endMs: 1800 }, reason: 'manual' },
      },
    ]);
    expect(ask('cut this', word(8))).toMatchObject({
      kind: 'none',
      message: 'That part is already cut.',
    });
  });

  it('"keep this" removes the cut that covers the words', () => {
    expect(commands(ask('keep this', word(8)))).toEqual([{ op: 'remove_cut', id: 'cut-um' }]);
  });

  it('"make this bigger/smaller" steps the caption size from the style default or the tweak', () => {
    const bigger = ask('make this bigger', word(2));
    expect(commands(bigger)).toEqual([{ op: 'set_caption_tweaks', tweaks: { sizePx: 101 } }]);
    expect(bigger).toMatchObject({ note: expect.stringContaining('88 → 101') as unknown });
    const tweaked = { ...plan, captions: { ...plan.captions, tweaks: { sizePx: 100 } } };
    expect(commands(ask('smaller please', word(2), tweaked))).toEqual([
      { op: 'set_caption_tweaks', tweaks: { sizePx: 85 } },
    ]);
  });

  it('"feature this word" adds a featured entry; an already featured word is refused', () => {
    expect(commands(ask('feature this word', word(5)))[0]).toMatchObject({
      op: 'set_style_slot',
      slot: 'featured',
    });
    expect(ask('feature this', word(7)).kind).toBe('none');
  });

  it('"emphasise" emphasises each word not yet emphasised', () => {
    expect(commands(ask('Emphasize these', word(9, 11)))).toEqual([
      { op: 'set_caption_emphasis', word: 9, emphasized: true },
      { op: 'set_caption_emphasis', word: 11, emphasized: true },
    ]);
  });

  it('"add zoom" adds a camera move of at least a second; "punch in" a punch-in', () => {
    expect(commands(ask('add zoom', word(0)))).toEqual([
      {
        op: 'add_camera_move',
        move: { id: 'cam-1', range: { startMs: 400, endMs: 1400 }, kind: 'zoom' },
      },
    ]);
    expect(commands(ask('punch in here', word(0)))[0]).toMatchObject({
      move: { kind: 'punch-in' },
    });
  });

  it('"add a whoosh here" puts the whoosh just before the words; an unknown sound is refused', () => {
    expect(commands(ask('add a whoosh here', word(5)))).toEqual([
      { op: 'add_sfx', sfx: { id: 'sfx-1', trackId: 'whoosh', atMs: 1700 } },
    ]);
    expect(ask('add a ding', word(5))).toMatchObject({ kind: 'none' });
  });

  it('"fix spelling to X" overrides one word, and replaces a span everywhere', () => {
    expect(commands(ask('fix spelling to "Nobody\'s"', word(0)))).toEqual([
      { op: 'set_caption_override', word: 0, text: "Nobody's" },
    ]);
    expect(commands(ask('should be Store Owners', word(6, 7)))).toEqual([
      { op: 'set_caption_replace', from: 'a store', to: 'Store Owners' },
    ]);
  });

  it('music louder, quieter and removed', () => {
    expect(commands(ask('make the music louder', word(0)))).toEqual([
      { op: 'set_music', music: { ...plan.audio.music, gainDb: -4 } },
    ]);
    expect(commands(ask('music quieter', word(0)))[0]).toMatchObject({ music: { gainDb: -12 } });
    expect(commands(ask('remove the music', word(0)))).toEqual([{ op: 'clear_music' }]);
  });

  it('says what it understands when nothing matches, and flags it as unmatched', () => {
    expect(ask('make it pop more', word(0))).toMatchObject({ kind: 'none', unmatched: true });
    expect(ask('add a pop', word(0)).kind).toBe('edit');
  });
});

describe('comment rules on items', () => {
  it('"remove" removes the commented item by kind', () => {
    expect(commands(ask('remove', item('cuts[1]')))).toEqual([
      { op: 'remove_cut', id: 'cut-pause' },
    ]);
    expect(commands(ask('delete this', item('style.slots.featured[1]')))).toEqual([
      {
        op: 'set_style_slot',
        slot: 'featured',
        value: [
          { id: 'f-nobody', anchor: { startWord: 0, endWord: 0 } },
          { id: 'f-orders', anchor: { startWord: 12, endWord: 12 } },
        ],
      },
    ]);
    expect(commands(ask('remove this', item('audio.music')))).toEqual([{ op: 'clear_music' }]);
  });

  it('"bigger" on a camera move zooms further, within the kind’s limits', () => {
    const move = {
      id: 'cam-1',
      range: { startMs: 400, endMs: 1400 },
      kind: 'punch' as const,
      target: 'face' as const,
      scale: 1.08,
    };
    const withMove = { ...plan, camera: { moves: [move] } };
    expect(ask('bigger', item('camera.moves[0]'), withMove)).toMatchObject({ kind: 'none' });
    expect(commands(ask('smaller', item('camera.moves[0]'), withMove))).toEqual([
      { op: 'remove_camera_move', id: 'cam-1' },
      { op: 'add_camera_move', move: { ...move, scale: 1.04 } },
    ]);
  });

  it('a comment on an item covers the words under it', () => {
    expect(commands(ask('emphasise', item('visuals[0]', 3800, 4300)))).toEqual([
      { op: 'set_caption_emphasis', word: 11, emphasized: true },
    ]);
  });
});

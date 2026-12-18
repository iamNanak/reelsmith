import {
  buildTimeline,
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { changeTimes, pacingIssues } from './pacing-issues.js';

const TEXT =
  'Apple just shipped a foldable phone and nobody noticed the price tag of 2400 dollars which is wild because Samsung did this in 2019 and they still sell it today for less money than Apple asks now';

interface ClipShape {
  /** When the first word starts, in ms. */
  readonly leadMs?: number;
  /** Silence after the last word, in ms. */
  readonly tailMs?: number;
}

/** Words 500 ms apart, 400 ms long: 37 words, the last ends at 18.4 s. */
function analysis(shape: ClipShape = {}): Analysis {
  const lead = shape.leadMs ?? 0;
  const words: TranscriptWord[] = TEXT.split(' ').map((text, i) => ({
    i,
    text,
    range: { startMs: lead + i * 500, endMs: lead + i * 500 + 400 },
    confidence: 0.98,
    filler: false,
  }));
  const last = words.at(-1)?.range.endMs ?? 0;
  return {
    media: { durationMs: last + (shape.tailMs ?? 300) },
    transcript: { words },
  } as unknown as Analysis;
}

function plan(over: Record<string, unknown> = {}): EditPlan {
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: '/clips/take.mov', analysisId: 'an-1' },
    canvases: ['9:16'],
    style: { id: 'mural', slots: {} },
    ...over,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

const cue = (id: string, startWord: number) => ({ id, anchor: { startWord, endWord: startWord } });
const featured = (...starts: number[]) => ({
  style: { id: 'mural', slots: { featured: starts.map((s, k) => cue(`c${String(k)}`, s)) } },
});
/** A cue every 4 s: nothing is ever still for long. */
const PACED = featured(1, 8, 16, 24, 32);

function run(p: EditPlan, a: Analysis = analysis()) {
  return pacingIssues({ plan: p, analysis: a });
}
const codes = (p: EditPlan, a?: Analysis) => run(p, a).map((issue) => issue.code);
const issue = (p: EditPlan, code: string, a?: Analysis) =>
  run(p, a).find((found) => found.code === code);

describe('pacingIssues', () => {
  it('passes a reel that changes something often and starts and ends on speech', () => {
    expect(run(plan(PACED))).toEqual([]);
  });

  it('HOOK_STILL when the first change lands after 2 s, naming when it lands', () => {
    const found = issue(plan(featured(6, 14, 22, 30)), 'HOOK_STILL');
    expect(found?.severity).toBe('warning');
    expect(found?.message).toContain('3.0 s');
    expect(found?.hint).toMatch(/\d+:(Apple|shipped|foldable|phone)/u);
  });

  it('HOOK_STILL when nothing changes at all', () => {
    expect(issue(plan(), 'HOOK_STILL')?.message).toContain('Nothing changes');
  });

  it('counts a jump cut, a camera accent or a hook card as the hook moving', () => {
    const late = featured(6, 14, 22, 30);
    const cut = { cuts: [{ id: 'k', range: { startMs: 1450, endMs: 1950 }, reason: 'manual' }] };
    const accent = {
      camera: { moves: [{ id: 'a', kind: 'punch', range: { startMs: 1000, endMs: 1400 } }] },
    };
    const hook = {
      style: { ...late.style, slots: { ...late.style.slots, hook: { text: 'Foldable' } } },
    };
    expect(codes(plan({ ...late, ...cut }))).not.toContain('HOOK_STILL');
    expect(codes(plan({ ...late, ...accent }))).not.toContain('HOOK_STILL');
    expect(codes(plan({ ...late, ...hook }))).not.toContain('HOOK_STILL');
  });

  it('STATIC_STRETCH names a long still stretch and the words to land on in it', () => {
    const found = issue(plan(featured(1, 24, 32, 39)), 'STATIC_STRETCH');
    expect(found?.message).toContain('0.5–12.0 s');
    expect(found?.hint).toMatch(/\d+:\w+/u);
  });

  it('STATIC_STRETCH counts the tail after the last change', () => {
    expect(issue(plan(featured(1, 8, 16)), 'STATIC_STRETCH')?.message).toContain('8.0–18.7 s');
  });

  it('a 5.5 s still stretch is reported', () => {
    const found = issue(plan(featured(1, 12, 16, 24, 32)), 'STATIC_STRETCH');
    expect(found?.message).toContain('0.5–6.0 s (5.5 s)');
  });

  it('a 4.9 s still stretch is not', () => {
    const camera = {
      camera: { moves: [{ id: 'a', kind: 'punch', range: { startMs: 5400, endMs: 5800 } }] },
    };
    expect(codes(plan({ ...featured(1, 16, 24, 32), ...camera }))).not.toContain('STATIC_STRETCH');
  });

  it('a B-roll picture coming and going counts as a change', () => {
    const stretch = featured(1, 20, 28, 36);
    const broll = {
      broll: [
        {
          id: 'b1',
          path: '/pics/a.jpg',
          anchor: { startWord: 8, endWord: 11 },
          layout: 'full',
        },
      ],
    };
    expect(codes(plan(stretch))).toContain('STATIC_STRETCH');
    expect(codes(plan({ ...stretch, ...broll }))).not.toContain('STATIC_STRETCH');
  });

  it("a board's actions count as changes, so a board that builds up is never still", () => {
    const stretch = featured(1, 28, 36);
    const board = (actions?: readonly { atWord: number; do: string; target: string }[]) => ({
      visuals: [
        {
          id: 'v1',
          template: 'versus',
          anchor: { startWord: 2, endWord: 26 },
          layout: 'full-screen',
          data: { left: { label: 'A' }, right: { label: 'B' }, ...(actions ? { actions } : {}) },
        },
      ],
    });
    const actions = [8, 14, 20].map((atWord, k) => ({
      atWord,
      do: 'reveal',
      target: k % 2 === 0 ? 'left' : 'right',
    }));
    expect(codes(plan({ ...stretch, ...board() }))).toContain('STATIC_STRETCH');
    expect(codes(plan({ ...stretch, ...board(actions) }))).not.toContain('STATIC_STRETCH');
  });

  it('counts an action whose word was cut at the next kept word in the visual, as render fires it', () => {
    const visual = (atWord: number) => ({
      visuals: [
        {
          id: 'v1',
          template: 'versus',
          anchor: { startWord: 2, endWord: 26 },
          layout: 'full-screen',
          data: {
            left: { label: 'A' },
            right: { label: 'B' },
            actions: [{ atWord, do: 'focus', target: 'left' }],
          },
        },
      ],
    });
    // Words 13–14 (6500–7400 ms) are cut: 1 s out, so word 15 plays at 6.5 s.
    const cuts = [{ id: 'k', range: { startMs: 6450, endMs: 7450 }, reason: 'retake' }];
    const p = plan({ ...visual(14), cuts });
    const timeline = buildTimeline(p, analysis());
    const word15 = timeline.words.find((w) => w.i === 15)?.output.startMs;
    expect(word15).toBeGreaterThan(6450);
    expect(changeTimes(p, timeline)).toContain(word15);
    // One past the visual's last kept word never fires.
    const late = plan({ ...visual(27), cuts });
    const word27 = timeline.words.find((w) => w.i === 27)?.output.startMs;
    expect(changeTimes(late, buildTimeline(late, analysis()))).not.toContain(word27);
  });

  it('FLASH_PIECE when a kept piece between two cuts is shorter than 300 ms', () => {
    const cuts = [
      { id: 'a', range: { startMs: 5000, endMs: 6000 }, reason: 'retake' },
      { id: 'b', range: { startMs: 6200, endMs: 7000 }, reason: 'retake' },
    ];
    const found = issue(plan({ ...PACED, cuts }), 'FLASH_PIECE');
    expect(found?.message).toContain('200 ms');
    expect(found?.message).toContain('5.0 s');
    expect(found?.path).toBe('cuts');
  });

  it('LATE_FIRST_WORD when the reel opens on silence, with the cut to add', () => {
    const found = issue(plan(PACED), 'LATE_FIRST_WORD', analysis({ leadMs: 1500 }));
    expect(found?.message).toContain('1.5 s');
    expect(found?.hint).toContain('0 to 1350');
    expect(codes(plan(PACED), analysis({ leadMs: 400 }))).not.toContain('LATE_FIRST_WORD');
  });

  it('TRAILING_SILENCE when the reel runs on after the last word', () => {
    const found = issue(plan(PACED), 'TRAILING_SILENCE', analysis({ tailMs: 3000 }));
    expect(found?.message).toContain('3.0 s');
    expect(found?.hint).toContain('18550');
  });

  it('judges output time: a cut that removes the opening silence clears LATE_FIRST_WORD', () => {
    const cuts = [{ id: 'k', range: { startMs: 0, endMs: 1350 }, reason: 'dead-air' }];
    expect(codes(plan({ ...PACED, cuts }), analysis({ leadMs: 1500 }))).not.toContain(
      'LATE_FIRST_WORD',
    );
  });
});

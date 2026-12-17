import {
  parseEditPlan,
  type Analysis,
  type EditPlan,
  type TranscriptWord,
} from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { loopIssues } from './loop-issues.js';

const SPEECH = 'Apple just shipped a foldable phone and nobody noticed the price tag at all';

/** Words 500 ms apart, 400 ms long; the clip ends 300 ms after the last word. */
function analysis(text: string): Analysis {
  const words: TranscriptWord[] = text.split(' ').map((word, i) => ({
    i,
    text: word,
    range: { startMs: i * 500, endMs: i * 500 + 400 },
    confidence: 0.98,
    filler: false,
  }));
  const last = words.at(-1)?.range.endMs ?? 0;
  return { media: { durationMs: last + 300 }, transcript: { words } } as unknown as Analysis;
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

const run = (p: EditPlan, text: string) => loopIssues({ plan: p, analysis: analysis(text) });
const lastWord = (text: string) => text.split(' ').length - 1;

const photo = (startWord: number, endWord: number) => ({
  visuals: [
    {
      id: 'p-1',
      template: 'photo',
      anchor: { startWord, endWord },
      layout: 'full-screen',
      data: { image: '/tmp/a.jpg' },
      theme: 'style-default',
    },
  ],
});

describe('loopIssues', () => {
  it('LOOP_BREAKER when the last kept words are "follow for more"', () => {
    const [found] = run(plan(), `${SPEECH} Follow for more.`);
    expect(found?.code).toBe('LOOP_BREAKER');
    expect(found?.severity).toBe('warning');
    expect(found?.path).toBe('cuts');
    expect(found?.message).toContain('follow for more');
    expect(found?.hint).toContain('last spoken line');
  });

  it.each(['like and subscribe', 'Link in bio!', 'comment below', 'FOLLOW KARO'])(
    'LOOP_BREAKER for the sign-off "%s"',
    (signOff) => {
      expect(run(plan(), `${SPEECH} ${signOff}`).map((i) => i.code)).toEqual(['LOOP_BREAKER']);
    },
  );

  it('looks only at the last 6 kept words', () => {
    const text = `follow for more ${SPEECH}`;
    expect(run(plan(), text)).toEqual([]);
    const text2 = `${SPEECH} follow for more`;
    const cut = { cuts: [{ id: 'k', range: { startMs: 7350, endMs: 9000 }, reason: 'manual' }] };
    expect(run(plan(cut), text2)).toEqual([]);
  });

  it('LOOP_BREAKER when a visual or hook card is on screen in the last 1000 ms', () => {
    const end = lastWord(SPEECH);
    const visual = run(plan(photo(end - 1, end)), SPEECH);
    expect(visual.map((i) => i.code)).toEqual(['LOOP_BREAKER']);
    expect(visual[0]?.message).toContain('visual');
    const hook = { style: { id: 'mural', slots: { hook: { text: 'Fold', untilWord: end } } } };
    const card = run(plan(hook), SPEECH);
    expect(card.map((i) => i.code)).toEqual(['LOOP_BREAKER']);
    expect(card[0]?.message).toContain('hook card');
  });

  it('is quiet when the visual ends well before the last second', () => {
    expect(run(plan(photo(2, 4)), SPEECH)).toEqual([]);
  });

  it('silent for a 15 s reel', () => {
    const long = `${SPEECH} ${SPEECH} follow for more`;
    expect(run(plan(), long)).toEqual([]);
  });

  it('still checks the hook card when no words are kept', () => {
    // A 3.5 s clip with no speech: the hook card shows its default 3 s, into the last second.
    const silent = {
      media: { durationMs: 3500 },
      transcript: { words: [] },
    } as unknown as Analysis;
    const hook = { style: { id: 'mural', slots: { hook: { text: 'Fold' } } } };
    const out = loopIssues({ plan: plan(hook), analysis: silent });
    expect(out.map((i) => i.code)).toEqual(['LOOP_BREAKER']);
    expect(out[0]?.message).toContain('hook card');
    expect(loopIssues({ plan: plan(), analysis: silent })).toEqual([]);
  });

  it('silent when the reel ends on plain speech', () => {
    expect(run(plan(), SPEECH)).toEqual([]);
  });
});

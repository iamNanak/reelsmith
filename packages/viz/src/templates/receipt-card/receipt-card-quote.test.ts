import { canvasSize, CanvasSchema, type TimelineWord } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';
import { validateVisual } from '../../application/validate-visual.js';
import { visualFrame } from '../../application/visual-frame.js';
import type { DisplayList } from '../../domain/display-list.js';
import { LEAD_MS } from '../../domain/motion.js';
import { MARKER } from './spoken-marks.js';

const headline = {
  kind: 'headline',
  source: 'Screen Realm',
  date: '30 Oct 2026',
  text: 'AI Made the Movie, But Audiences Didn’t Show Up',
  excerpt:
    'Released in Chinese cinemas on October 23, Sanxingdui: Future Past had earned just 1.41 million yuan by October 29.',
  url: 'screenrealm.com',
};

/** Words 300 ms apart from 1 s, each heard for 250 ms. */
function spoken(line: string): TimelineWord[] {
  return line.split(' ').map((text, i) => {
    const startMs = 1000 + i * 300;
    const range = { startMs, endMs: startMs + 250 };
    return { i, text, emphasis: false, source: range, output: range };
  });
}

function frame(data: Record<string, unknown>, line: string, atMs: number): DisplayList {
  const words = spoken(line);
  const visual = {
    ...visualOf('receipt-card', data),
    anchor: { startWord: 0, endWord: words.length - 1 },
  };
  const last = words.at(-1)?.output.endMs ?? 1000;
  return visualFrame({
    visual,
    theme: { id: 'test' },
    size: canvasSize('9:16'),
    atMs,
    window: { startMs: 1000, endMs: last },
    words,
  });
}

/** The marked text on screen, line by line, cut at whole chars. */
function marked(list: DisplayList): string[] {
  return ofKind(list, 'text').flatMap((t) =>
    (t.highlights ?? []).map((h) => t.text.slice(Math.floor(h.from), Math.ceil(h.to))),
  );
}

const markedChars = (list: DisplayList) =>
  ofKind(list, 'text').reduce(
    (sum, t) => sum + (t.highlights ?? []).reduce((s, h) => s + h.to - h.from, 0),
    0,
  );

const READ = 'and it really earned just 1,41 million yuan so far';
/** The word "earned" (index 3) starts at 1900 ms. */
const AT_EARNED = 1900;

describe('receipt-card with a quoted excerpt', () => {
  it('lays out source bold · date grey, then the headline bold', () => {
    const text = ofKind(frame(headline, 'nothing here', 1500), 'text');
    const [source, date] = text;
    expect(source).toMatchObject({ text: 'Screen Realm', color: 'text' });
    expect(source?.font.weight).toBe(700);
    // At the 4% floor "Screen Realm · 30 Oct 2026" is wider than the card: the date goes under.
    expect(date).toMatchObject({ text: '30 Oct 2026', color: 'neutral', x: source?.x });
    expect(date?.y).toBeGreaterThan(source?.y ?? 0);
    expect(text.find((t) => t.text.startsWith('AI'))?.font.weight).toBe(700);
    expect(validateVisual(visualOf('receipt-card', headline))).toEqual([]);
  });

  it('shows the excerpt in quotes beside a thin rule, last, with no url or logo', () => {
    const list = frame(headline, 'nothing here', 1500);
    const quote = ofKind(list, 'text').filter((t) => t.font.weight === 400 && t.color === 'text');
    const [first] = quote;
    expect(first?.text.startsWith('“Released')).toBe(true);
    expect(quote.at(-1)?.text.endsWith('29.”')).toBe(true);
    const rule = ofKind(list, 'rect').find((r) => r.fill === 'neutral' && r.width < 10);
    expect(rule?.x).toBeLessThan(first?.x ?? 0);
    expect(rule?.height).toBeGreaterThan((quote.length - 1) * (first?.font.sizePx ?? 0));
    expect(texts(list).at(-1)).toBe(quote.at(-1)?.text);
    expect(texts(list)).not.toContain('screenrealm.com');
  });

  it('keeps a short source and date on one line', () => {
    const short = { ...headline, source: 'Caixin', date: '2026' };
    const [source, date] = ofKind(frame(short, 'x', 1500), 'text');
    expect(date).toMatchObject({ text: '· 2026', y: source?.y });
    expect(date?.x).toBeGreaterThan(source?.x ?? 0);
  });

  it('marks nothing before the words are read, then grows word by word as they are', () => {
    const before = frame(headline, READ, AT_EARNED - 10);
    expect(marked(before)).toEqual([]);
    const sizes = [AT_EARNED + 100, AT_EARNED + 250, AT_EARNED + 700, AT_EARNED + 1300].map(
      (atMs) => markedChars(frame(headline, READ, atMs)),
    );
    for (let i = 1; i < sizes.length; i += 1) expect(sizes[i]).toBeGreaterThan(sizes[i - 1] ?? 0);
    const done = frame(headline, READ, AT_EARNED + 1600);
    expect(marked(done).join(' ')).toBe('earned just 1.41 million yuan');
    const highlight = ofKind(done, 'text').find((t) => t.highlights !== undefined);
    expect(highlight?.highlights?.[0]?.fill).toBe(MARKER);
  });

  it('grows inside the word being read, not a word at a time', () => {
    const half = frame(headline, READ, AT_EARNED + 125);
    expect(marked(half)).toEqual(['ear']);
  });

  it('marks headline words the speaker reads', () => {
    const list = frame(headline, 'audiences didn’t show up at all', 3500);
    expect(marked(list).join(' ')).toBe('Audiences Didn’t Show Up');
  });

  it('marks nothing when the speech never reads the card', () => {
    for (const atMs of [1500, 2500, 3500])
      expect(marked(frame(headline, 'nobody went to see it in the end', atMs))).toEqual([]);
  });

  it('is pure: the same frame every time', () => {
    expect(frame(headline, READ, 2600)).toEqual(frame(headline, READ, 2600));
  });

  it('works on a post too, with the source and date under the quote', () => {
    const post = {
      ...headline,
      kind: 'post',
      author: '@screenrealm',
      text: 'China’s AI film flopped',
      excerpt: 'Future Past had earned just 1.41 million yuan by October 29.',
    };
    const list = frame(post, READ, AT_EARNED + 1600);
    expect(texts(list)[1]).toBe('@screenrealm');
    expect(marked(list).join(' ')).toBe('earned just 1.41 million yuan');
    expect(validateVisual(visualOf('receipt-card', post))).toEqual([]);
  });

  it('refuses an excerpt on a chat, and reports one too long for the card', () => {
    const chat = {
      kind: 'chat',
      source: 'Discord',
      messages: [{ text: 'hi' }],
      url: 'discord.gg/x',
      excerpt: 'no',
    };
    expect(validateVisual(visualOf('receipt-card', chat))[0]).toMatchObject({
      path: 'data.excerpt',
      message: 'a chat has no excerpt; drop excerpt',
    });
    const long = { ...headline, excerpt: 'many words here '.repeat(12).trim() };
    const issues = validateVisual(visualOf('receipt-card', long));
    expect(issues.map((i) => i.path)).toContain('data.excerpt');
  });

  it.each(CanvasSchema.options)('fits on %s, every text at the 4%% floor or more', (canvas) => {
    const size = canvasSize(canvas);
    const visual = visualOf('receipt-card', headline);
    expect(validateVisual(visual, { size })).toEqual([]);
    for (const t of ofKind(frameAt(visual, SETTLE_AT_MS, canvas), 'text'))
      expect(t.font.sizePx).toBeGreaterThanOrEqual(Math.ceil(size.height * 0.04));
  });

  it('keeps lead time out of the match: the visual starts LEAD_MS before its words', () => {
    expect(marked(frame(headline, READ, 1000 - LEAD_MS + 10))).toEqual([]);
  });
});

import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';
import { initialOf } from './card-stack.js';

const card = (data: Record<string, unknown>, layout: 'full-screen' | 'split' = 'full-screen') =>
  visualOf('receipt-card', data, layout);
const post = {
  kind: 'post',
  source: 'X',
  author: '@naval',
  text: 'Learn to sell. Learn to build.',
  date: '2019',
  url: 'x.com/naval',
};
const chat = {
  kind: 'chat',
  source: 'Discord',
  messages: [
    { text: 'Is the beta out?' },
    { author: 'Priya', text: 'Shipping today' },
    { text: 'Finally' },
  ],
  url: 'discord.gg/reels',
};
const accents = (list: ReturnType<typeof frameAt>) => [
  ...ofKind(list, 'path').filter((p) => p.fill === 'accent'),
  ...ofKind(list, 'rect').filter((r) => r.fill === 'accent'),
  ...ofKind(list, 'text').filter((t) => t.color === 'accent'),
];
const without = (key: string, data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([k]) => k !== key));

describe('receipt-card', () => {
  it('shows a post with its author initial, text, source, date and url', () => {
    const list = frameAt(card(post), SETTLE_AT_MS);
    expect(texts(list).join(' | ')).toBe(
      'N | @naval | Learn to | sell. | Learn to | build. | X · 2019 | x.com/naval',
    );
    expect(accents(list)).toHaveLength(1);
    expect(accents(list)[0]?.kind).toBe('path');
  });

  it('draws a plain avatar for a post without an author', () => {
    const list = frameAt(card(without('author', post)), SETTLE_AT_MS);
    expect(texts(list)[0]).toBe('Learn to');
    expect(ofKind(list, 'path')).toHaveLength(1);
  });

  it('shows a headline with the source in the accent colour and the headline big', () => {
    const headline = {
      kind: 'headline',
      source: 'Reuters',
      author: 'Jane Doe',
      text: 'Short video overtakes TV for under-25s',
      date: '3 Dec 2026',
      url: 'reuters.com/tech',
    };
    const text = ofKind(frameAt(card(headline), SETTLE_AT_MS), 'text');
    expect(text[0]).toMatchObject({ text: 'Reuters', color: 'accent' });
    expect(text.filter((t) => t.color === 'accent')).toHaveLength(1);
    const title = text.find((t) => t.text.startsWith('Short'));
    expect(title?.font.sizePx).toBeGreaterThan(text[0]?.font.sizePx ?? 0);
    expect(texts(frameAt(card(headline), SETTLE_AT_MS)).join(' ')).toMatch(
      /under-25s Jane Doe · 3 Dec 2026 reuters\.com\/tech$/u,
    );
  });

  it('builds a chat in message by message, naming only senders who are named', () => {
    const early = texts(frameAt(card(chat), 1000));
    expect(early).toEqual(['Is the', 'beta out?', 'Discord', 'discord.gg/reels']);
    const settled = frameAt(card(chat), SETTLE_AT_MS);
    expect(texts(settled)).toEqual([
      'Is the',
      'beta out?',
      'P',
      'Priya',
      'Shipping',
      'today',
      'Finally',
      'Discord',
      'discord.gg/reels',
    ]);
    const opacities = ofKind(settled, 'text').map((t) => [t.text, t.opacity ?? 1]);
    expect(opacities.filter(([, o]) => o !== 1)).toEqual([['Priya', 0.7]]);
  });

  it('keeps anonymous senders grey and accents the newest named sender on screen', () => {
    const avatars = (atMs: number) => ofKind(frameAt(card(chat), atMs), 'path').map((p) => p.fill);
    expect(avatars(SETTLE_AT_MS)).toEqual(['neutral', 'accent', 'neutral']);
    expect(avatars(1200)).toEqual(['neutral']);
    expect(avatars(1500)).toEqual(['neutral', 'accent']);
  });

  it('needs text for a post and a headline, and messages for a chat only', () => {
    const issues = (data: Record<string, unknown>) =>
      validateVisual(card(data)).map((i) => [i.path, i.message]);
    expect(issues(without('text', post))).toEqual([
      ['data.text', 'a post needs text: the words exactly as published'],
    ]);
    expect(issues({ ...post, messages: [{ text: 'hi' }] })).toEqual([
      ['data.messages', 'messages are only for kind "chat"; put the words in text'],
    ]);
    expect(issues({ kind: 'chat', source: 'Slack', url: 'a.b' })[0]?.[0]).toBe('data.messages');
    expect(issues({ ...chat, text: 'x', author: 'y' }).map((i) => i[0])).toEqual([
      'data.text',
      'data.author',
    ]);
    const five = Array.from({ length: 5 }, () => ({ text: 'hi' }));
    expect(issues({ ...chat, messages: five })[0]?.[1]).toBe('at most 4 messages stay readable');
  });

  it('asks for a shorter url when it does not fit one line', () => {
    const long = card({ ...post, url: 'x.com/naval/status/1234567890' });
    expect(validateVisual(long)[0]).toMatchObject({ code: 'TEXT_TOO_LONG', path: 'data.url' });
    expect(validateVisual(long, { size: canvasSize('16:9') })).toEqual([]);
  });

  it('reports a post too long for its lines, and a chat too long for a split', () => {
    const essay = card({ ...post, text: 'word '.repeat(39).trim() });
    expect(validateVisual(essay).map((i) => i.code)).toContain('TEXT_TOO_LONG');
    const long = 'A message long enough to take three lines';
    const busy = card(
      { ...chat, messages: [1, 2, 3, 4].map(() => ({ author: 'Sam', text: long })) },
      'split',
    );
    expect(validateVisual(busy).map((i) => i.code)).toContain('TOO_DENSE');
  });

  it('takes the initial from a name or handle', () => {
    expect(initialOf('@naval')).toBe('N');
    expect(initialOf('élan')).toBe('É');
    expect(initialOf('__')).toBeUndefined();
  });
});

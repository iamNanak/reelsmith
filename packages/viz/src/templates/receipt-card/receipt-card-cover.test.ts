import { canvasSize } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { visualFrame } from '../../application/visual-frame.js';
import { itemBox } from '../../domain/item-box.js';
import { bodyTextPx, contentBox, minTextPx } from '../../domain/safe-area.js';
import { frameAt, ofKind, SETTLE_AT_MS, visualOf } from '../../../test/support/frames.js';

const size = canvasSize('9:16');
const box = contentBox('full-screen', size);
const headline = {
  kind: 'headline',
  source: 'Reuters',
  author: 'Jane Doe',
  text: 'AI ate TV',
  date: '3 Dec 2026',
  url: 'reuters.com/tech',
};
const LEAD = '/pictures/lead.jpg';
const LOGO = '/pictures/reuters.png';
const card = (data: Record<string, unknown>) => visualOf('receipt-card', data);
const settled = (data: Record<string, unknown>) => frameAt(card(data), SETTLE_AT_MS);
/** The card's plate: the first rect after the full-frame backdrop. */
const plate = (data: Record<string, unknown>) => ofKind(settled(data), 'rect')[1];
const headlineText = (data: Record<string, unknown>) =>
  ofKind(settled(data), 'text').find((t) => t.color === 'text');

describe('receipt-card on a 9:16 cover', () => {
  it('is about 85% of the frame wide, kept in the box', () => {
    const rect = plate(headline);
    expect(rect?.width).toBe(Math.min(box.width, Math.round(size.width * 0.85)));
    expect(rect?.width ?? 0).toBeGreaterThan(size.width * 0.8);
    expect(rect?.x ?? 0).toBeGreaterThanOrEqual(box.x);
  });

  it('sits in the middle of the box', () => {
    const rect = plate(headline);
    const above = (rect?.y ?? 0) - box.y;
    const below = box.y + box.height - (rect?.y ?? 0) - (rect?.height ?? 0);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
  });

  it('draws a short headline about twice the old size', () => {
    const old = Math.round(bodyTextPx(size) * 1.6);
    expect(headlineText(headline)?.font.sizePx ?? 0).toBeGreaterThanOrEqual(old * 1.8);
  });

  it('draws the lead picture edge to edge above the text, and none without one', () => {
    const list = settled({ ...headline, image: LEAD });
    const [image] = ofKind(list, 'image');
    const rect = plate(headline);
    expect(image).toMatchObject({ ref: LEAD, cover: { zoom: 1, x: 0.5, y: 0.5 } });
    expect(image?.width).toBe(rect?.width);
    const firstText = Math.min(...ofKind(list, 'text').map((t) => t.y));
    expect((image?.y ?? 0) + (image?.height ?? 0)).toBeLessThanOrEqual(firstText);
    expect(ofKind(settled(headline), 'image')).toEqual([]);
  });

  it('shrinks the picture before the headline when room is tight', () => {
    const plain = headlineText(headline)?.font.sizePx;
    const lead = { ...headline, image: LEAD };
    expect(headlineText(lead)?.font.sizePx).toBe(plain);
    const [image] = ofKind(settled(lead), 'image');
    const full = Math.round(((plate(lead)?.width ?? 0) * 9) / 16);
    expect(image?.height ?? 0).toBeLessThan(full);
    expect(image?.height ?? 0).toBeGreaterThanOrEqual(full / 2);
  });

  it('shrinks a longer headline only once the picture is at its smallest', () => {
    const long = { ...headline, text: 'Short video overtakes TV for viewers under 25' };
    const lead = { ...long, image: LEAD };
    const [image] = ofKind(settled(lead), 'image');
    expect(image?.height).toBe(Math.round(Math.round(((plate(lead)?.width ?? 0) * 9) / 16) / 2));
    expect(headlineText(lead)?.font.sizePx ?? 0).toBeLessThan(headlineText(long)?.font.sizePx ?? 0);
  });

  it('draws the logo left of the source, about its height', () => {
    const list = settled({ ...headline, logo: LOGO });
    const [logo] = ofKind(list, 'image');
    const [source] = ofKind(list, 'text').filter((t) => t.text === 'Reuters');
    expect(logo).toMatchObject({ ref: LOGO, width: logo?.height, height: source?.font.sizePx });
    const logoRight = { x: 0, width: 0, ...logo };
    expect(logoRight.x + logoRight.width).toBeLessThan(source?.x ?? 0);
  });

  it('draws nothing below the box, with a gap, for every kind', () => {
    const long = 'A long headline that runs on and on '.repeat(3).trim();
    const cases = [
      { ...headline, text: long, image: LEAD, logo: LOGO },
      { ...headline, image: LEAD },
      { kind: 'post', source: 'X', author: '@naval', text: long, url: 'x.com/naval', image: LEAD },
      {
        kind: 'chat',
        source: 'Discord',
        messages: [1, 2, 3].map(() => ({ author: 'Sam', text: 'A fairly long chat message' })),
        url: 'discord.gg/reels',
      },
    ];
    for (const data of cases) {
      const bottoms = settled(data)
        .items.slice(1)
        .map((item) => itemBox(item))
        .map((b) => (b === undefined ? 0 : b.y + b.height));
      expect(Math.max(...bottoms)).toBeLessThanOrEqual(box.y + box.height - minTextPx(size));
      expect(validateVisual(card(data))).toEqual([]);
    }
  });

  it('takes image and logo paths, and no picture on a chat', () => {
    const issues = (data: Record<string, unknown>) =>
      validateVisual(card(data)).map((i) => [i.path, i.message]);
    expect(issues({ ...headline, image: '/a/lead.gif' })).toEqual([
      ['data.image', 'image must be a .jpg, .jpeg, .png or .webp file path'],
    ]);
    const chat = { kind: 'chat', source: 'Slack', messages: [{ text: 'hi' }], url: 'a.b' };
    expect(issues({ ...chat, image: LEAD })).toEqual([
      ['data.image', 'a chat has no lead picture; drop image'],
    ]);
    expect(issues({ ...chat, logo: LOGO })).toEqual([]);
  });

  it('gives up the gap under the card before failing a long headline above the captions', () => {
    const captionBox = { x: 106, y: 1228, width: 868, height: 276 };
    const long = {
      ...headline,
      source: 'TechNode',
      author: 'Jessie Wu',
      date: '28 Sep 2026',
      url: 'technode.com',
      text: 'China’s first AI-produced theatrical film sets October 23 release',
    };
    expect(validateVisual(card(long), { size, captionBox })).toEqual([]);
  });

  it('puts the lead picture behind the card, dimmed, when there is no room for it on top', () => {
    const captionBox = { x: 106, y: 1228, width: 868, height: 276 };
    const long = {
      ...headline,
      text: 'China’s first AI-produced theatrical film sets October 23 release',
      image: LEAD,
    };
    const items = visualFrame({
      visual: card(long),
      theme: { id: 'test' },
      size,
      atMs: SETTLE_AT_MS,
      window: { startMs: 0, endMs: 2_000 },
      captionBox,
    }).items;
    const picture = items.find((i) => i.kind === 'image' && i.ref === LEAD);
    expect(picture).toMatchObject({ x: 0, y: 0, width: size.width, height: size.height });
    expect(picture?.opacity ?? 1).toBeLessThan(0.6);
    const plateAt = items.findIndex(
      (i) => i.kind === 'rect' && i.fill === 'background' && i.opacity === 0.9,
    );
    expect(plateAt).toBeGreaterThan(items.indexOf(picture as (typeof items)[number]));
    expect(validateVisual(card(long), { size, captionBox })).toEqual([]);
    const short = ofKind(settled({ ...headline, image: LEAD }), 'image')[0];
    expect(short?.width).toBeLessThan(size.width);
  });
});

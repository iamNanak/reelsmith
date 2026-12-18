import { canvasSize } from '@reelsmith/schema';
import { safeBox } from '../../domain/safe-area.js';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { visualActiveRange } from '../../domain/motion.js';
import type { DisplayImage, DisplayList } from '../../domain/display-list.js';
import {
  frameAt,
  ofKind,
  SETTLE_AT_MS,
  visualOf,
  WINDOW,
  WORDS,
} from '../../../test/support/frames.js';
import { MARKER } from '../receipt-card/spoken-marks.js';
import { toScreen } from './camera.js';

const range = visualActiveRange({ window: WINDOW, words: WORDS });
/** The six test words never match a quote, so a sweep starts at settle and lasts 600 ms a line. */
const SWEPT_AT_MS = SETTLE_AT_MS + 700;
const BOX = { x: 0.1, y: 0.5, width: 0.8, height: 0.02 };

const card = (data: Record<string, unknown> = {}) =>
  visualOf('source-card', {
    image: '/clips/article.png',
    imageSize: { width: 1290, height: 2796 },
    quotes: [{ text: 'Rents rose forty percent', boxes: [BOX] }],
    ...data,
  });

function imageOf(list: DisplayList): DisplayImage {
  const image = ofKind(list, 'image')[0];
  if (image?.cover === undefined) throw new Error('no covered image');
  return image;
}

/** Screen point of an image point given as fractions, through the drawn image's own cover. */
function screenOf(
  list: DisplayList,
  size: { width: number; height: number },
  at: { x: number; y: number },
) {
  const image = imageOf(list);
  const frame = {
    card: { x: image.x, y: image.y, width: image.width, height: image.height },
    image: size,
  };
  return toScreen(frame, image.cover ?? { zoom: 1, x: 0.5, y: 0.5 }, {
    x: at.x * size.width,
    y: at.y * size.height,
  });
}

const markers = (list: DisplayList, fill = MARKER) =>
  ofKind(list, 'rect').filter((r) => r.fill === fill);

describe('source-card', () => {
  it('marker lands on the box', () => {
    const size = { width: 1290, height: 2796 };
    const list = frameAt(card(), SWEPT_AT_MS);
    const [mark] = markers(list);
    if (mark === undefined) throw new Error('no marker');
    const centre = screenOf(list, size, { x: BOX.x + BOX.width / 2, y: BOX.y + BOX.height / 2 });
    expect(mark.x + mark.width / 2).toBeCloseTo(centre.x, 0);
    expect(mark.y + mark.height / 2).toBeCloseTo(centre.y, 0);
    const left = screenOf(list, size, { x: BOX.x, y: BOX.y });
    const right = screenOf(list, size, { x: BOX.x + BOX.width, y: BOX.y });
    expect(Math.abs(mark.width - (right.x - left.x))).toBeLessThanOrEqual(1);
  });

  it('no marker before the sweep starts', () => {
    expect(markers(frameAt(card(), SETTLE_AT_MS - 100))).toEqual([]);
    expect(markers(frameAt(card(), range.startMs + 50))).toEqual([]);
  });

  it('tall page opens on the quote', () => {
    const size = { width: 1290, height: 12_000 };
    const boxes = [{ ...BOX, y: 0.8 }];
    const visual = card({ imageSize: size, quotes: [{ text: 'deep in the page', boxes }] });
    const list = frameAt(visual, range.startMs);
    const image = imageOf(list);
    const centre = screenOf(list, size, { x: 0.5, y: 0.8 + BOX.height / 2 });
    expect(centre.y).toBeGreaterThan(image.y);
    expect(centre.y).toBeLessThan(image.y + image.height);
  });

  it('landscape page keeps its full width', () => {
    const visual = card({ imageSize: { width: 1440, height: 900 } });
    const list = frameAt(visual, SWEPT_AT_MS);
    const image = imageOf(list);
    expect(image.width).toBe(safeBox(canvasSize('9:16')).width);
    expect(image.height).toBeLessThan(image.width);
  });

  it('dark page uses an underline bar', () => {
    const list = frameAt(card({ page: 'dark' }), SWEPT_AT_MS);
    expect(markers(list)).toEqual([]);
    const [bar] = markers(list, '#facc15ff');
    if (bar === undefined) throw new Error('no bar');
    const size = { width: 1290, height: 2796 };
    const top = screenOf(list, size, { x: BOX.x, y: BOX.y });
    const bottom = screenOf(list, size, { x: BOX.x, y: BOX.y + BOX.height });
    expect(bar.height).toBeLessThan(bottom.y - top.y);
    expect(bar.y).toBeGreaterThanOrEqual(bottom.y - 1);
  });

  it('markers on adjacent lines never stack', () => {
    const boxes = [
      { x: 0.06, y: 0.42, width: 0.88, height: 0.024 },
      { x: 0.06, y: 0.446, width: 0.6, height: 0.024 },
    ];
    const [top, bottom] = markers(
      frameAt(card({ quotes: [{ text: 'two lines', boxes }] }), SETTLE_AT_MS + 1250),
    );
    if (top === undefined || bottom === undefined) throw new Error('two markers expected');
    expect(top.y + top.height).toBeLessThanOrEqual(bottom.y + 1e-6);
  });

  it('without imageSize nothing is marked, the card still draws', () => {
    const list = frameAt(card({ imageSize: undefined }), SWEPT_AT_MS);
    expect(markers(list)).toEqual([]);
    expect(ofKind(list, 'image')).toHaveLength(1);
  });

  it('no boxes: no marker, no error', () => {
    const visual = card({ quotes: [{ text: 'Rents rose forty percent' }] });
    expect(markers(frameAt(visual, SWEPT_AT_MS))).toEqual([]);
    expect(validateVisual(visual, { size: canvasSize('9:16') })).toEqual([]);
  });

  it('draws the source in a neutral pill with the one accent dot', () => {
    const list = frameAt(card({ source: 'example.com' }), SWEPT_AT_MS);
    expect(ofKind(list, 'text').map((t) => t.text)).toEqual(['example.com']);
    expect(ofKind(list, 'rect').some((r) => r.fill === 'neutral')).toBe(true);
    const accents = list.items.filter((i) => JSON.stringify(i).includes('"accent"'));
    expect(accents).toHaveLength(1);
  });

  it('reports SOURCE_TEXT_SMALL', () => {
    const visual = card({
      imageSize: { width: 1290, height: 12_000 },
      quotes: [{ text: 'tiny', boxes: [{ ...BOX, height: 0.002 }] }],
    });
    const issues = validateVisual(visual, { size: canvasSize('9:16') });
    expect(issues.map((i) => [i.code, i.severity, i.path])).toEqual([
      ['SOURCE_TEXT_SMALL', 'warning', 'data.quotes[0]'],
    ]);
    expect(issues[0]?.message).toBe('the quoted text is too small to read even zoomed in');
  });

  it('reports SOURCE_TEXT_SMALL on a very tall page that render decodes smaller', () => {
    const visual = card({
      imageSize: { width: 1290, height: 40_000 },
      quotes: [{ text: 'tiny', boxes: [{ ...BOX, height: 0.0015 }] }],
    });
    const issues = validateVisual(visual, { size: canvasSize('9:16') });
    expect(issues.map((i) => [i.code, i.path])).toEqual([['SOURCE_TEXT_SMALL', 'data.quotes[0]']]);
  });
});

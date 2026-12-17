import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { visualActiveRange } from '../../domain/motion.js';
import {
  frameAt,
  ofKind,
  SETTLE_AT_MS,
  texts,
  visualOf,
  WINDOW,
  WORDS,
} from '../../../test/support/frames.js';

const device = (data: Record<string, unknown> = {}) =>
  visualOf('device-frame', { device: 'browser', media: '/clips/pricing.png', ...data });
const range = visualActiveRange({ window: WINDOW, words: WORDS });
const imageAt = (atMs: number, visual = device()) => ofKind(frameAt(visual, atMs), 'image')[0];
const ripples = (atMs: number, visual: ReturnType<typeof device>) =>
  ofKind(frameAt(visual, atMs), 'path').filter((p) => p.stroke !== undefined);

describe('device-frame', () => {
  it('browser: top bar with three dots and the url, content image below with cover crop', () => {
    const list = frameAt(device({ url: 'example.com/plans' }), SETTLE_AT_MS);
    const fills = ofKind(list, 'path').map((p) => p.fill);
    expect(fills).toEqual(expect.arrayContaining(['#ff5f57ff', '#febc2eff', '#28c840ff']));
    expect(ofKind(list, 'rect').some((r) => r.fill === '#eceff1ff')).toBe(true);
    expect(texts(list)).toEqual(['example.com/plans']);
    const bar = ofKind(list, 'rect').find((r) => r.fill === '#eceff1ff');
    const image = ofKind(list, 'image')[0];
    expect(image?.y).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));
    expect(image?.cover?.zoom).toBe(1);
  });

  it('phone: rounded body and a notch; content radius > 0', () => {
    const list = frameAt(
      visualOf('device-frame', { device: 'phone', media: '/clips/app.mp4' }),
      SETTLE_AT_MS,
    );
    const rects = ofKind(list, 'rect').filter((r) => r.fill === '#111111ff');
    expect(rects[0]?.radius).toBeGreaterThan(0);
    expect(rects).toHaveLength(2);
    expect(ofKind(list, 'image')[0]?.radius).toBeGreaterThan(0);
  });

  it('an image scrolls cover.y from 0 to scroll by the stressed word, never past it', () => {
    const visual = device({ scroll: 0.6 });
    expect(imageAt(range.startMs, visual)?.cover?.y).toBe(0);
    for (let at = range.startMs; at < range.endMs; at += 40) {
      expect(imageAt(at, visual)?.cover?.y ?? 0).toBeLessThanOrEqual(0.6 + 1e-9);
    }
    expect(imageAt(SETTLE_AT_MS + 40, visual)?.cover?.y).toBeCloseTo(0.6, 6);
  });

  it('a video uses frameMs = startMs + localMs and has no cover.y motion', () => {
    const visual = visualOf('device-frame', {
      device: 'phone',
      media: '/clips/app.mov',
      startMs: 2000,
    });
    const first = ofKind(frameAt(visual, range.startMs), 'image')[0];
    const later = ofKind(frameAt(visual, range.startMs + 500), 'image')[0];
    expect(first?.frameMs).toBe(2000);
    expect(later?.frameMs).toBe(2500);
    expect(later?.cover?.y).toBe(first?.cover?.y);
  });

  it('the click ripple appears at the click point after settle and fades', () => {
    const visual = device({ click: { x: 0.5, y: 0.4 } });
    expect(ripples(SETTLE_AT_MS - 200, visual)).toHaveLength(0);
    const early = ripples(SETTLE_AT_MS + 100, visual);
    const late = ripples(SETTLE_AT_MS + 500, visual);
    expect(early).toHaveLength(1);
    expect(late).toHaveLength(1);
    expect(early[0]?.stroke?.color).toBe('accent');
    expect(late[0]?.opacity ?? 1).toBeLessThan(early[0]?.opacity ?? 1);
  });

  it('url on a phone and scroll on a video are SLOT_INVALID', () => {
    const phoneUrl = validateVisual(
      visualOf('device-frame', { device: 'phone', media: '/a.png', url: 'example.com' }),
    );
    expect(phoneUrl.map((i) => [i.code, i.path])).toEqual([['SLOT_INVALID', 'data.url']]);
    expect(phoneUrl[0]?.message).toContain('drop url');
    const scrollVideo = validateVisual(
      visualOf('device-frame', { device: 'phone', media: '/a.mp4', scroll: 0.5 }),
    );
    expect(scrollVideo.map((i) => i.path)).toEqual(['data.scroll']);
    expect(validateVisual(device({ startMs: 100 })).map((i) => i.path)).toEqual(['data.startMs']);
  });

  it('asks for a screenshot or recording path and a known device', () => {
    const issues = validateVisual(device({ media: '/notes.pdf' }));
    expect(issues[0]?.message).toContain('screenshot');
    expect(issues[0]?.message).toContain('recording');
    expect(validateVisual(device({ device: 'tablet' }))[0]?.message).toContain(
      '"browser" or "phone"',
    );
  });

  it('the url text is at least minTextPx on 9:16 and 16:9', () => {
    const visual = device({ url: 'example.com/plans' });
    for (const [canvas, min] of [
      ['9:16', 77],
      ['16:9', 44],
    ] as const) {
      const sizes = frameAt(visual, SETTLE_AT_MS, canvas).items.flatMap((i) =>
        i.kind === 'text' ? [i.font.sizePx] : [],
      );
      expect(sizes.length).toBe(1);
      expect(sizes[0]).toBeGreaterThanOrEqual(min);
    }
  });
});

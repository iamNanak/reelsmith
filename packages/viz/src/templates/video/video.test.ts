import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { visualActiveRange } from '../../domain/motion.js';
import { frameAt, ofKind, texts, visualOf, WINDOW, WORDS } from '../../../test/support/frames.js';

const video = (
  data: Record<string, unknown> = {},
  layout: 'full-screen' | 'split' = 'full-screen',
) => visualOf('video', { video: '/clips/street.mp4', ...data }, layout);
const range = visualActiveRange({ window: WINDOW, words: WORDS });
const clipAt = (atMs: number, visual = video(), canvas: '9:16' | '16:9' = '9:16') =>
  ofKind(frameAt(visual, atMs, canvas), 'image')[0];

describe('video', () => {
  it('fills the whole frame with the clip, cropped to fit, on every canvas', () => {
    expect(clipAt(1500)).toMatchObject({
      ref: '/clips/street.mp4',
      x: 0,
      y: 0,
      width: 1080,
      height: 1920,
      cover: { zoom: 1, x: 0.5, y: 0.5 },
    });
    expect(clipAt(1500, video(), '16:9')).toMatchObject({ width: 1920, height: 1080 });
  });

  it('fills the top half of a split down to the seam', () => {
    const list = frameAt(video({}, 'split'), WINDOW.startMs);
    expect(ofKind(list, 'image')[0]).toMatchObject({ x: 0, y: 0, width: 1080, height: 958 });
  });

  it('plays the clip in real time from its first frame on screen', () => {
    expect(clipAt(range.startMs)?.frameMs).toBe(0);
    expect(clipAt(range.startMs + 400)?.frameMs).toBe(400);
    expect(clipAt(range.startMs + 1000)?.frameMs).toBe(1000);
  });

  it('starts from startMs, the liveliest part get_broll picked', () => {
    expect(clipAt(range.startMs, video({ startMs: 2500 }))?.frameMs).toBe(2500);
    expect(clipAt(range.startMs + 40, video({ startMs: 2500 }))?.frameMs).toBe(2540);
  });

  it('cuts bands off the top and bottom by zooming onto the kept band', () => {
    const clip = clipAt(1500, video({ crop: { top: 0.1, bottom: 0.3 } }));
    expect(clip?.cover?.zoom).toBeCloseTo(1 / 0.6, 6);
    expect(clip?.cover?.y).toBeCloseTo(0.25, 6);
  });

  it('keeps a wide clip wide: a 4:3 window across a white frame', () => {
    const list = frameAt(video({ onWhite: true }), 1500);
    expect(ofKind(list, 'rect')[0]).toMatchObject({ x: 0, y: 0, width: 1080, height: 1920 });
    expect(ofKind(list, 'image')[0]).toMatchObject({ x: 0, y: 555, width: 1080, height: 810 });
  });

  it('keeps the footage’s source link as data only', () => {
    expect(validateVisual(video({ sourceUrl: 'https://example.org/trailer' }))).toEqual([]);
    expect(validateVisual(video({ sourceUrl: 'not a link' })).map((i) => i.path)).toEqual([
      'data.sourceUrl',
    ]);
  });

  it('draws a short caption on a plate', () => {
    expect(texts(frameAt(video({ caption: 'Mumbai, 2024' }), 2000))).toEqual(['Mumbai, 2024']);
  });

  it('asks for a clip file and a whole-ms start', () => {
    const issues = validateVisual(video({ video: '/pics/cinema.jpg' }));
    expect(issues.map((i) => [i.code, i.path])).toEqual([['SLOT_INVALID', 'data.video']]);
    expect(issues[0]?.message).toContain('find_broll');
    expect(validateVisual(video({ startMs: -5 })).map((i) => i.path)).toEqual(['data.startMs']);
    expect(validateVisual(video({ video: '/clips/a.MOV' }))).toEqual([]);
  });

  it('allows full-screen and split only', () => {
    const issues = validateVisual(visualOf('video', { video: '/a.mp4' }, 'behind-speaker'));
    expect(issues.length).toBeGreaterThan(0);
  });
});

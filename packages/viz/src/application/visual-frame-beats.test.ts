import { canvasSize, type VizSpec } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { visualOf, WINDOW, WORDS } from '../../test/support/frames.js';
import { visualFrame } from './visual-frame.js';

/** Beat snap (#32) on whole frames: no beats is today's look, byte for byte. */

describe('no beats', () => {
  const visuals: VizSpec[] = [
    visualOf('versus', {
      title: 'Rent or buy?',
      left: { label: 'Rent', value: '₹18 L' },
      right: { label: 'Buy', value: '₹25 L' },
      actions: [
        { atWord: 2, do: 'focus', target: 'left' },
        { atWord: 4, do: 'win', target: 'right' },
      ],
    }),
    visualOf('short-list', {
      title: 'Three things',
      items: ['One', 'Two', 'Three'],
      actions: [{ atWord: 3, do: 'focus', target: '2' }],
    }),
  ];
  const request = (visual: VizSpec, atMs: number) => ({
    visual,
    theme: { id: 'test' },
    size: canvasSize('9:16'),
    atMs,
    window: WINDOW,
    words: WORDS,
  });
  const times = Array.from({ length: 40 }, (_, k) => 700 + k * 90);

  it('draws byte-identical frames with an empty beat list', () => {
    for (const visual of visuals) {
      expect(visualFrame(request(visual, 2000)).items.length).toBeGreaterThan(0);
      for (const atMs of times) {
        const plain = JSON.stringify(visualFrame(request(visual, atMs)));
        const empty = JSON.stringify(visualFrame({ ...request(visual, atMs), beatsMs: [] }));
        expect(empty).toBe(plain);
      }
    }
  });

  it('moves the frames once there are beats (the test above could not pass by accident)', () => {
    const [visual] = visuals;
    if (visual === undefined) throw new Error('no visual');
    const moved = times.some(
      (atMs) =>
        JSON.stringify(visualFrame(request(visual, atMs))) !==
        JSON.stringify(visualFrame({ ...request(visual, atMs), beatsMs: [1090, 1690] })),
    );
    expect(moved).toBe(true);
  });
});

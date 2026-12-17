import { canvasSize, type Canvas } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { validateVisual } from '../../application/validate-visual.js';
import { allowedArea, type Box } from '../../domain/safe-area.js';
import { frameAt, ofKind, SETTLE_AT_MS, texts, visualOf } from '../../../test/support/frames.js';

const comment = {
  kind: 'comment',
  handle: '@maya.codes',
  text: 'This cut my editing time in half',
};

function expectPathInside(d: string, area: Box): void {
  const nums = (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i] ?? 0;
    const y = nums[i + 1] ?? 0;
    expect(x).toBeGreaterThanOrEqual(area.x - 0.5);
    expect(x).toBeLessThanOrEqual(area.x + area.width + 0.5);
    expect(y).toBeGreaterThanOrEqual(area.y - 0.5);
    expect(y).toBeLessThanOrEqual(area.y + area.height + 0.5);
  }
}

describe('social-proof comment', () => {
  it('draws handle and wrapped text on a white card', () => {
    const list = frameAt(visualOf('social-proof', comment), SETTLE_AT_MS);
    expect(ofKind(list, 'rect').some((r) => r.fill === '#ffffffff')).toBe(true);
    expect(texts(list)).toContain('@maya.codes');
    expect(texts(list).join(' ')).toContain('editing time');
    expect(
      ofKind(list, 'text').find((t) => t.text === '@maya.codes')?.font.weight,
    ).toBeGreaterThanOrEqual(600);
  });

  it('uses a round avatar image when given (image.radius = half its size), a gradient circle otherwise', () => {
    const withImage = frameAt(
      visualOf('social-proof', { ...comment, avatar: '/tmp/maya.png' }),
      SETTLE_AT_MS,
    );
    const [image] = ofKind(withImage, 'image');
    expect(image?.radius).toBe((image?.width ?? 0) / 2);
    const plain = frameAt(visualOf('social-proof', comment), SETTLE_AT_MS);
    expect(ofKind(plain, 'image')).toHaveLength(0);
    const circle = ofKind(plain, 'rect').find((r) => r.gradient !== undefined);
    expect(circle?.gradient).toEqual({ from: 'accent', to: 'neutral', angleDeg: 135 });
    expect(circle?.radius).toBe((circle?.width ?? 0) / 2);
  });

  it('121 characters is SLOT_INVALID', () => {
    const issues = validateVisual(
      visualOf('social-proof', { ...comment, text: 'word '.repeat(24) + 'x' }),
    );
    expect(issues[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.text' });
    expect(
      validateVisual(visualOf('social-proof', { ...comment, text: 'word '.repeat(24) })),
    ).toEqual([]);
  });
});

const followers = { kind: 'followers', from: 90_000, to: 100_000 };

describe('social-proof followers', () => {
  it('counts from→to by the stressed word', () => {
    const visual = visualOf('social-proof', followers);
    expect(texts(frameAt(visual, 1100))[0]).not.toBe('100K followers');
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual(['100K followers']);
  });

  it('shows the milestone text in accent once reached', () => {
    const visual = visualOf('social-proof', { ...followers, milestone: '100K club' });
    expect(texts(frameAt(visual, 1100))[0]).toMatch(/followers$/u);
    const settled = ofKind(frameAt(visual, SETTLE_AT_MS), 'text');
    expect(settled.map((t) => t.text)).toEqual(['100K club']);
    expect(settled[0]?.color).toBe('accent');
  });

  it('counting down (to < from) counts down and never shows the milestone', () => {
    const visual = visualOf('social-proof', {
      kind: 'followers',
      from: 100_000,
      to: 90_000,
      milestone: '100K club',
    });
    expect(texts(frameAt(visual, 1100))[0]).toMatch(/followers$/u);
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual(['90K followers']);
    expect(texts(frameAt(visual, 2600))).toEqual(['90K followers']);
  });
});

const likes = { kind: 'likes', count: 12_000 };

function heartPaths(visual: ReturnType<typeof visualOf>, atMs: number, canvas: Canvas) {
  return ofKind(frameAt(visual, atMs, canvas), 'path').filter((p) => p.fill === '#ff3b5cff');
}

describe('social-proof likes', () => {
  it('count ticks up by settle', () => {
    const visual = visualOf('social-proof', likes);
    expect(texts(frameAt(visual, 1100))[0]).not.toBe('12K likes');
    expect(texts(frameAt(visual, SETTLE_AT_MS))).toEqual(['12K likes']);
  });

  it('hearts rise and fade after settle, the same every run', () => {
    const visual = visualOf('social-proof', likes);
    expect(heartPaths(visual, SETTLE_AT_MS - 100, '9:16')).toHaveLength(0);
    const early = heartPaths(visual, SETTLE_AT_MS + 200, '9:16');
    const later = heartPaths(visual, SETTLE_AT_MS + 900, '9:16');
    expect(early.length).toBeGreaterThan(0);
    expect(early[0]?.opacity).toBeGreaterThan(later[0]?.opacity ?? 1);
    expect(heartPaths(visual, SETTLE_AT_MS + 900, '9:16')).toEqual(later);
    expect(heartPaths(visual, SETTLE_AT_MS + 4000, '9:16')).toHaveLength(0);
  });

  it('every heart stays inside ctx.box at every 40 ms on 9:16, 16:9 and split', () => {
    const cases = [
      ['9:16', 'full-screen'],
      ['16:9', 'full-screen'],
      ['9:16', 'split'],
      ['16:9', 'split'],
      ['9:16', 'behind-speaker'],
      ['16:9', 'behind-speaker'],
    ] as const;
    for (const [canvas, layout] of cases) {
      const area = allowedArea(layout, canvasSize(canvas));
      const visual = visualOf('social-proof', likes, layout);
      for (let t = 1000; t < 6000; t += 40) {
        for (const heart of heartPaths(visual, t, canvas)) {
          expectPathInside(heart.d, area);
        }
      }
    }
  });
});

describe('social-proof validation', () => {
  it('an unknown kind is SLOT_INVALID at data.kind', () => {
    const issues = validateVisual(visualOf('social-proof', { kind: 'shares', count: 3 }));
    expect(issues[0]).toMatchObject({ code: 'SLOT_INVALID', path: 'data.kind' });
  });
});

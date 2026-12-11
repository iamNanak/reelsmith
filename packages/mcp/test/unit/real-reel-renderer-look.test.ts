import { ok } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { createRealReelRenderer } from '../../src/adapters/real/real-reel-renderer.adapter.js';
import { report, request, stub } from './real-reel-stub.js';

describe('real ReelRenderer adapter with a look', () => {
  it('passes nothing extra without a look', async () => {
    const seen: unknown[] = [];
    const s = stub({
      openSourceFrames: (req) => {
        seen.push(req.autoColour);
        return ok('source');
      },
      render: (req) => {
        seen.push(req.transitions, req.emojis);
        return Promise.resolve(ok(report('/out/take1.mp4')));
      },
    });
    await createRealReelRenderer(s.engines).render(request);
    expect(seen).toEqual([undefined, undefined, undefined]);
  });

  it('hands auto colour to the source and transitions and picked pops to render', async () => {
    const seen: unknown[] = [];
    const s = stub({
      openSourceFrames: (req) => {
        seen.push(req.autoColour);
        return ok('source');
      },
      render: (req) => {
        seen.push(
          req.transitions,
          req.emojis?.map((pop) => pop.emoji),
        );
        return Promise.resolve(ok(report('/out/take1.mp4')));
      },
    });
    const look = {
      emojis: 'auto',
      emojiOverrides: [{ word: 3, emoji: '1f602' }],
      transitions: 'push',
      autoColour: 'on',
    } as const;
    await createRealReelRenderer(s.engines).render({ ...request, look });
    expect(seen).toEqual([{ strength: 0.7 }, 'push', ['1f525', '1f602']]);
  });
});

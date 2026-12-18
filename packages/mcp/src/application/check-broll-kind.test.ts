import type { Visual } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { kindOf } from './check-broll.js';

const at = (layout: string) => ({ layout }) as unknown as Visual;

describe('kindOf', () => {
  it('reads face-circle as a split, full-screen as a cover, the rest as an overlay', () => {
    expect(kindOf(at('face-circle'))).toBe('split');
    expect(kindOf(at('split'))).toBe('split');
    expect(kindOf(at('full-screen'))).toBe('cover');
    expect(kindOf(at('top-card'))).toBe('overlay');
  });
});

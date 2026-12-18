import { describe, expect, it } from 'vitest';
import { activeLook, lookLine, renderKey } from './render-look.js';

describe('renderKey with emojiPlacement', () => {
  it('renderKey unchanged when emojiPlacement is auto or emojis off', () => {
    expect(renderKey('p1', { emojiPlacement: 'caption' })).toBe('p1');
    expect(renderKey('p1', { emojis: 'off', emojiPlacement: 'caption' })).toBe('p1');
    const auto = renderKey('p1', { emojis: 'auto' });
    expect(renderKey('p1', { emojis: 'auto', emojiPlacement: 'auto' })).toBe(auto);
  });

  it('caption placement changes the key', () => {
    const auto = renderKey('p1', { emojis: 'auto' });
    const caption = renderKey('p1', { emojis: 'auto', emojiPlacement: 'caption' });
    expect(caption).not.toBe(auto);
    expect(activeLook({ emojis: 'auto', emojiPlacement: 'caption' })).toEqual({
      emojis: 'auto',
      emojiPlacement: 'caption',
    });
    expect(lookLine({ emojis: 'auto', emojiPlacement: 'caption' })).toBe(
      'look: emoji pops beside the captions',
    );
  });
});

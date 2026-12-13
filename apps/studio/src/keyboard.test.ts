import { describe, expect, it } from 'vitest';
import { createShuttle } from './keyboard.js';

describe('createShuttle', () => {
  it('speeds up on repeat presses and K stops', () => {
    const shuttle = createShuttle();
    expect([shuttle.press('l'), shuttle.press('l'), shuttle.press('l')]).toEqual([1, 2, 4]);
    expect(shuttle.stop()).toBe(0);
    expect(shuttle.press('l')).toBe(1);
  });

  it('Space resets the count, so the next L plays at normal speed', () => {
    const shuttle = createShuttle();
    shuttle.press('l');
    shuttle.press('l');
    shuttle.reset();
    expect(shuttle.press('l')).toBe(1);
  });
});

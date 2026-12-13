import { describe, expect, it } from 'vitest';
import { stackOf } from './error-stack.js';

describe('stackOf', () => {
  it('gives an Error its stack, with the message', () => {
    expect(stackOf(new Error('boom'))).toMatch(/^Error: boom\n\s+at /u);
  });

  it('falls back to name and message when an Error has no stack', () => {
    const error = new TypeError('bad');
    delete error.stack;
    expect(stackOf(error)).toBe('TypeError: bad');
  });

  it('turns anything else into text', () => {
    expect(stackOf('plain')).toBe('plain');
    expect(stackOf(42)).toBe('42');
  });
});

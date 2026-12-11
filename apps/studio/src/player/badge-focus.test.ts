import { describe, expect, it, vi } from 'vitest';
import { keepFocus } from './badge-focus.js';

describe('keepFocus', () => {
  it('moves focus to the fallback when the focused control was hidden', () => {
    const fallback = { focus: vi.fn() };
    keepFocus({ wasActive: true, stillShown: false, fallback });
    expect(fallback.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('leaves focus alone when the control stays or was not focused', () => {
    const fallback = { focus: vi.fn() };
    keepFocus({ wasActive: true, stillShown: true, fallback });
    keepFocus({ wasActive: false, stillShown: false, fallback });
    expect(fallback.focus).not.toHaveBeenCalled();
  });
});

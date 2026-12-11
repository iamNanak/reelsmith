import { describe, expect, it } from 'vitest';
import { loadPreviewMode, PREVIEW_MODE_KEY, savePreviewMode } from './preview-mode.js';

describe('preview mode', () => {
  it('loads the saved mode, draft by default or when the value is unknown', () => {
    expect(loadPreviewMode({ getItem: () => null })).toBe('draft');
    expect(loadPreviewMode({ getItem: () => 'raw' })).toBe('raw');
    expect(loadPreviewMode({ getItem: () => 'final' })).toBe('final');
    expect(loadPreviewMode({ getItem: () => 'nonsense' })).toBe('draft');
  });

  it('reads and writes under its own key', () => {
    const keys: string[] = [];
    loadPreviewMode({ getItem: (k) => (keys.push(k), null) });
    const saved: string[] = [];
    savePreviewMode('final', {
      setItem: (k, v) => {
        keys.push(k);
        saved.push(v);
      },
    });
    expect(saved).toEqual(['final']);
    expect(keys).toEqual([PREVIEW_MODE_KEY, PREVIEW_MODE_KEY]);
  });

  it('a storage that throws (private mode) falls back quietly', () => {
    const boom = () => {
      throw new Error('denied');
    };
    expect(loadPreviewMode({ getItem: boom })).toBe('draft');
    expect(() => {
      savePreviewMode('raw', { setItem: boom });
    }).not.toThrow();
  });

  it('works with no storage at all (Node has no localStorage)', () => {
    expect(loadPreviewMode()).toBe('draft');
    expect(() => {
      savePreviewMode('raw');
    }).not.toThrow();
  });
});

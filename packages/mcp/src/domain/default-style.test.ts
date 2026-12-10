import { describe, expect, it } from 'vitest';
import { defaultStyle } from './default-style.js';

function s(id: string, guide?: string): { id: string; guide?: string } {
  return guide === undefined ? { id } : { id, guide };
}

describe('defaultStyle', () => {
  it('picks mural when it is installed, even when another style sorts first and has a guide', () => {
    expect(defaultStyle([s('golden', 'g'), s('mural', 'm')])?.id).toBe('mural');
  });

  it('else the first style with a guide, else the first one', () => {
    expect(defaultStyle([s('plain'), s('noir', 'n')])?.id).toBe('noir');
    expect(defaultStyle([s('plain'), s('noir')])?.id).toBe('plain');
    expect(defaultStyle<{ id: string }>([])).toBeUndefined();
  });
});

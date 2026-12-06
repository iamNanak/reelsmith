import { describe, expect, it } from 'vitest';
import { nextFreeName } from './next-free-name.js';

describe('nextFreeName', () => {
  it('returns the base name when it is free', () => {
    expect(nextFreeName('take1.mp4', new Set())).toBe('take1.mp4');
  });

  it('adds " (2)" before the extension when the base is taken', () => {
    expect(nextFreeName('take1.mp4', new Set(['take1.mp4']))).toBe('take1 (2).mp4');
  });

  it('counts up past every taken number', () => {
    const existing = new Set(['take1.mp4', 'take1 (2).mp4']);
    expect(nextFreeName('take1.mp4', existing)).toBe('take1 (3).mp4');
  });

  it('handles names without an extension', () => {
    expect(nextFreeName('notes', new Set(['notes']))).toBe('notes (2)');
  });

  it('treats a leading dot as part of the name, not an extension', () => {
    expect(nextFreeName('.env', new Set(['.env']))).toBe('.env (2)');
  });

  it('keeps only the last extension', () => {
    expect(nextFreeName('reel.final.mp4', new Set(['reel.final.mp4']))).toBe('reel.final (2).mp4');
  });

  it('continues numbering when the base already ends in " (2)"', () => {
    expect(nextFreeName('take1 (2).mp4', new Set(['take1 (2).mp4']))).toBe('take1 (3).mp4');
  });

  it('does not restart at 2 for a numbered base', () => {
    expect(nextFreeName('take1 (5).mp4', new Set(['take1 (5).mp4']))).toBe('take1 (6).mp4');
  });

  it('returns a numbered base unchanged when it is free', () => {
    expect(nextFreeName('take1 (2).mp4', new Set(['take1.mp4']))).toBe('take1 (2).mp4');
  });
});

import { describe, expect, it } from 'vitest';
import { AGENT_STORAGE_KEY, cardAction, loadAgent } from './skills-model.js';

const storage = (value: string | null) => ({
  getItem: (key: string) => (key === AGENT_STORAGE_KEY ? value : null),
});

describe('loadAgent', () => {
  it('returns the saved agent, else Claude Code', () => {
    expect(loadAgent(storage('codex'))).toBe('codex');
    expect(loadAgent(storage('cursor'))).toBe('claude');
    expect(loadAgent(storage(null))).toBe('claude');
    expect(loadAgent(undefined)).toBe('claude');
  });
});

describe('cardAction', () => {
  it('offers Add, Remove, or a note for a folder the store did not make', () => {
    expect(cardAction('absent')).toEqual({ op: 'add', label: 'Add' });
    expect(cardAction('installed')).toEqual({ op: 'remove', label: 'Remove' });
    expect(cardAction('taken')).toHaveProperty('note');
  });
});

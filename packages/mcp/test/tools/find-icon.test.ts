import { afterEach, describe, expect, it } from 'vitest';
import { startHarness, type Harness } from '../harness.js';

let h: Harness;

afterEach(async () => {
  await h.close();
});

describe('find_icon', () => {
  it('suggests icons with their glyph strings and says what to do next', async () => {
    h = await startHarness();
    const found = await h.call('find_icon', { query: 'rocket' });
    expect(found.isError).toBe(false);
    expect(found.text).toContain('icon:rocket');
    expect(found.text).toContain('next: put one in a visual');
    const icons = found.structured['icons'] as { glyph: string }[];
    expect(icons[0]?.glyph).toBe('icon:rocket');
  });

  it('adds emoji for a Hinglish word', async () => {
    h = await startHarness();
    const found = await h.call('find_icon', { query: 'paisa' });
    expect(found.text).toContain('emoji: emoji:💰');
    expect(found.structured['emojis']).toContain('emoji:💰');
  });

  it('answers a query with no match without an error', async () => {
    h = await startHarness();
    const found = await h.call('find_icon', { query: 'zzqqx' });
    expect(found.isError).toBe(false);
    expect(found.text).toContain('no icon matched "zzqqx"');
    expect(found.structured['icons']).toEqual([]);
  });

  it('refuses an empty query', async () => {
    h = await startHarness();
    const found = await h.call('find_icon', { query: '   ' });
    expect(found.isError).toBe(true);
  });
});

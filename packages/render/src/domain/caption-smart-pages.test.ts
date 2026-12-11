import { describe, expect, it } from 'vitest';
import { buildCaptionPagesWith } from './caption-pages.js';
import type { CaptionUnit } from './caption-units.js';

function flowing(texts: readonly string[]): CaptionUnit[] {
  return texts.map((text, index) => {
    const startMs = index * 320;
    const endMs = startMs + 300;
    return { words: [index], text, emphasis: false, startMs, endMs, highlightEndMs: endMs + 20 };
  });
}

function texts(pages: ReturnType<typeof buildCaptionPagesWith>): string[] {
  return pages.map((page) =>
    page.lines.map((line) => line.map((u) => u.text).join(' ')).join(' / '),
  );
}

describe('caption pages at cuts and clauses', () => {
  const words = ['Nobody', 'tells', 'you', 'this', 'about', 'running', 'a', 'small', 'shop'];

  it('never lets a page cross a hard cut', () => {
    // A cut at 1000 ms: "this" (960–1260, middle 1110) is already in the next shot.
    const pages = buildCaptionPagesWith(flowing(words), { breaksMs: [1000] });
    expect(texts(pages)).toEqual(['Nobody tells you', 'this about running / a small shop']);
  });

  it('ends a page at the cut even when its last word is held past it', () => {
    const units = flowing(['one', 'two']).map((unit) => ({ ...unit, highlightEndMs: 2000 }));
    const [first] = buildCaptionPagesWith([units[0] as CaptionUnit], { breaksMs: [500] });
    expect(first?.endMs).toBe(500);
    expect(buildCaptionPagesWith(units.slice(0, 1), {})[0]?.endMs).toBe(2000);
  });

  it('keeps the old pages without breaks or clauses', () => {
    expect(texts(buildCaptionPagesWith(flowing(words), {}))).toEqual([
      'Nobody tells you / this about running',
      'a small shop',
    ]);
  });

  it('ends a page at a clause once it is half full', () => {
    const units = flowing(['So', 'after', 'ten', 'years,', 'I', 'quit', 'my', 'job']);
    expect(texts(buildCaptionPagesWith(units, { clauses: true }))).toEqual([
      'So after ten / years,',
      'I quit my job',
    ]);
    expect(texts(buildCaptionPagesWith(units, {}))).toEqual([
      'So after ten / years, I quit my',
      'job',
    ]);
  });

  it('reads a comma after a filler as rhythm, not a clause', () => {
    const units = flowing(['I', 'can', 'just,', 'you', 'know,', 'punch', 'in', 'the', 'words']);
    expect(texts(buildCaptionPagesWith(units, { clauses: true }))).toEqual([
      'I can just, you / know, punch in the',
      'words',
    ]);
  });

  it('does not end a short page at a clause', () => {
    const units = flowing(['Hi,', 'I', 'am', 'Asha']);
    expect(texts(buildCaptionPagesWith(units, { clauses: true }))).toEqual(['Hi, I am Asha']);
  });
});

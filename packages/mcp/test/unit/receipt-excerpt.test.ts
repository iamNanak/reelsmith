import { describe, expect, it } from 'vitest';
import { pageReceipt, type Receipt } from '../../src/domain/receipt.js';
import { receiptCardData } from '../../src/domain/receipt-card.js';
import { pickExcerpt, sentences } from '../../src/domain/receipt-excerpt.js';
import { pagePassages } from '../../src/domain/receipt-passages.js';

const LEAD =
  'AI-generated video is no longer anything new. But a 100-minute theatrical feature film that uses AI throughout has secured an official screening license.';
const SECOND =
  'On Sunday, Bona Film Group announced that Sanxingdui: Future Past is set to hit cinemas nationwide on October 23, 2026.';
const THIRD =
  'The production team says the film took two years to make, using more than 1.2 million source images and going through over 100 full-film iterations.';

const PAGE = `<html><head>
<meta property="og:description" content="AI-generated video is no longer anything new. But a 100-minute">
</head><body><nav><p>Home and every other link in the menu bar of this page, ending here.</p></nav>
<article>
<p>Every Wednesday and Friday, our Briefing newsletter delivers the news straight to your inbox.</p>
<p>${LEAD}</p>
<figure><p>A still from the film, shown at a trade fair in Chengdu last month.</p></figure>
<p>${SECOND.replace('Sanxingdui', '<em>Sanxingdui</em>')}</p>
<p>Making a movie with AI takes more than prompts</p>
<p>${THIRD}</p>
<script>var p = "<p>not text at all, only a script that happens to hold a paragraph.</p>";</script>
</article></body></html>`;

describe('pagePassages', () => {
  it('reads the story paragraphs from <article>, lead first, skipping boxes and subheads', () => {
    expect(pagePassages(PAGE)).toEqual({
      passages: [LEAD, SECOND, THIRD],
      from: '<article> or <body> <p> elements',
    });
  });

  it('prefers JSON-LD articleBody, and finds nothing on a page with no story', () => {
    const ld = `<script type="application/ld+json">{"@type":"NewsArticle","articleBody":"${LEAD}\\n\\n${THIRD}"}</script>`;
    expect(pagePassages(`${ld}${PAGE}`)).toEqual({
      passages: [LEAD, THIRD],
      from: 'JSON-LD articleBody',
    });
    expect(pagePassages('<html><body><p>Hi.</p></body></html>')).toBeUndefined();
  });

  it('keeps the passages on a headline receipt with where they came from', () => {
    const read = pageReceipt(
      `<meta property="og:title" content="AI film sets release">${PAGE}`,
      'web',
    );
    expect(read?.passages?.[0]).toBe(LEAD);
    expect(read?.fields['passages']).toBe('<article> or <body> <p> elements');
  });
});

describe('pickExcerpt', () => {
  const passages = [LEAD, SECOND, THIRD];

  it('splits sentences without breaking numbers or names', () => {
    expect(sentences(`${LEAD} Next one.`)).toHaveLength(3);
    expect(sentences('It earned 1.41 million yuan. Mr. Li said so.')[0]).toBe(
      'It earned 1.41 million yuan.',
    );
  });

  it('quotes the sentence the speaker reads, matching numbers however they are written', () => {
    const line = 'they used 1,2 million images over two years';
    expect(pickExcerpt(passages, line, 200)).toBe(THIRD);
  });

  it('falls back to the lead when the line matches nothing', () => {
    expect(pickExcerpt(passages, 'subscribe and follow for more', 200)).toBe(LEAD);
    expect(pickExcerpt(passages, 'anything', 60)).toBe(
      'AI-generated video is no longer anything new.',
    );
    expect(pickExcerpt([], 'anything', 200)).toBeUndefined();
  });

  it('cuts a long sentence with an ellipsis, keeping the words the line reads', () => {
    const got = pickExcerpt(passages, 'over 100 full-film iterations', 80) ?? '';
    expect(got.length).toBeLessThanOrEqual(80);
    expect(got.startsWith('…')).toBe(true);
    expect(got).toContain('100 full-film');
    expect(THIRD).toContain(got.replace(/^…|…$/gu, ''));
  });

  it('only ever returns the page’s own words', () => {
    for (const line of ['October 23 cinemas', 'license', 'Bona', '']) {
      const got = (pickExcerpt(passages, line, 120) ?? '').replace(/^…|…$/gu, '');
      expect(passages.join(' ')).toContain(got);
    }
  });
});

describe('receiptCardData with a quote', () => {
  const receipt: Receipt = {
    platform: 'news',
    kind: 'headline',
    url: 'https://technode.com/story',
    source: 'TechNode',
    text: 'AI film sets release',
    passages: [LEAD, THIRD],
    method: 'page-metadata',
    fields: {},
    fetchedAt: '2026-12-11T00:00:00Z',
  };

  it('adds the excerpt only when asked, at most the card limit', () => {
    expect(receiptCardData(receipt, 200)).not.toHaveProperty('excerpt');
    const data = receiptCardData(receipt, 200, { line: '1.2 million images', chars: 500 });
    expect(data['excerpt']).toBe(THIRD);
    const bare: Receipt = Object.fromEntries(
      Object.entries(receipt).filter(([k]) => k !== 'passages'),
    ) as unknown as Receipt;
    expect(receiptCardData(bare, 200, { line: 'x', chars: 200 })).not.toHaveProperty('excerpt');
  });
});

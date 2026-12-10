import { describe, expect, it } from 'vitest';
import { brandReplaceRules, mergeBrandTerms } from './brand-terms.js';

/** "text@0.4" sets a word's confidence (default 0.95). */
function words(script: string) {
  return script.split(' ').map((token, i) => {
    const [text = '', confidence = '0.95'] = token.split('@');
    return { i, text, confidence: Number(confidence) };
  });
}

const reelsmith = { term: 'Reelsmith' };

describe('brandReplaceRules', () => {
  it('fixes case and spacing of a term, joined or split, whatever whisper was sure of', () => {
    const rules = brandReplaceRules({
      words: words('I built reelsmith and Reel Smith, and OPEN AI loves it'),
      terms: [reelsmith, { term: 'OpenAI' }],
    });
    expect(rules).toEqual([
      { from: 'reelsmith', to: 'Reelsmith' },
      { from: 'Reel Smith', to: 'Reelsmith' },
      { from: 'OPEN AI', to: 'OpenAI' },
    ]);
  });

  it('fixes a near miss only where whisper was unsure', () => {
    const unsure = brandReplaceRules({
      words: words('try real@0.42 smith today'),
      terms: [reelsmith],
    });
    expect(unsure).toEqual([{ from: 'real smith', to: 'Reelsmith' }]);
    const sure = brandReplaceRules({ words: words('try real smith today'), terms: [reelsmith] });
    expect(sure).toEqual([]);
  });

  it('uses what the user says the term sounds like', () => {
    const rules = brandReplaceRules({
      words: words('we use Wicked Club daily'),
      terms: [{ term: 'Wiki Club', soundsLike: ['wicked club'] }],
    });
    expect(rules).toEqual([{ from: 'Wicked Club', to: 'Wiki Club' }]);
  });

  it("keeps a possessive: VDU's becomes Vidu's", () => {
    const rules = brandReplaceRules({
      words: words("Even VDU's new model and reelsmith’s editor"),
      terms: [{ term: 'Vidu', soundsLike: ['VDU'] }, reelsmith],
    });
    expect(rules).toEqual([
      { from: "VDU's", to: "Vidu's" },
      { from: 'reelsmith’s', to: 'Reelsmith’s' },
    ]);
  });

  it('leaves words that are already right, and gives each phrase one rule', () => {
    const rules = brandReplaceRules({
      words: words('Reelsmith, reelsmith and reelsmith.'),
      terms: [reelsmith],
    });
    expect(rules).toEqual([{ from: 'reelsmith', to: 'Reelsmith' }]);
  });

  it('never fuzzes short terms into ordinary words', () => {
    const rules = brandReplaceRules({
      words: words('the motion@0.3 is fine'),
      terms: [{ term: 'Notion' }],
    });
    expect(rules).toEqual([]);
  });
});

describe('mergeBrandTerms', () => {
  it('adds, replaces by term (any case) and removes, keeping the list sorted', () => {
    const merged = mergeBrandTerms([{ term: 'Zeta' }, { term: 'Reelsmith' }], {
      add: [{ term: 'reelsmith', soundsLike: ['real smith'] }, { term: 'Alpha' }],
      remove: ['ZETA'],
    });
    expect(merged).toEqual([{ term: 'Alpha' }, { term: 'reelsmith', soundsLike: ['real smith'] }]);
  });

  it('removes before it adds, so one call can replace a term', () => {
    const merged = mergeBrandTerms([{ term: 'Vidu', soundsLike: ['VDU', "VDU's"] }], {
      remove: ['vidu'],
      add: [{ term: 'Vidu', soundsLike: ['VDU'] }],
    });
    expect(merged).toEqual([{ term: 'Vidu', soundsLike: ['VDU'] }]);
  });
});

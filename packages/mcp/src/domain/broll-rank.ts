import type { BrollCandidate } from '../ports/broll-library.port.js';

const GLUE = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'at', 'and', 'with', 'to', 'for']);

/** Lower case, letters only, a plural "s" dropped: "Cinemas" and "cinema" match. */
function stem(word: string): string {
  const bare = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return bare.length > 3 && bare.endsWith('s') && !bare.endsWith('ss') ? bare.slice(0, -1) : bare;
}

function terms(text: string): string[] {
  return text
    .split(/[\s,/-]+/u)
    .map(stem)
    .filter((t) => t !== '' && !GLUE.has(t));
}

/** How many of the query's words the candidate's title or tags name. */
export function matchCount(candidate: BrollCandidate, query: string): number {
  const own = new Set([...terms(candidate.title), ...(candidate.tags ?? []).flatMap(terms)]);
  return new Set(terms(query).filter((t) => own.has(t))).size;
}

/**
 * Candidates that name more of the query's words first (the source's order kept among equals),
 * with how many each names: a picture whose title and tags name none of the words is a guess.
 */
export function rankCandidates(
  candidates: readonly BrollCandidate[],
  query: string,
): { candidate: BrollCandidate; matches: number }[] {
  return candidates
    .map((candidate, k) => ({ candidate, matches: matchCount(candidate, query), k }))
    .sort((a, b) => b.matches - a.matches || a.k - b.k)
    .map(({ candidate, matches }) => ({ candidate, matches }));
}

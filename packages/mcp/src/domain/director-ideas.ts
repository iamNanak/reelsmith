import type { PicturePhrase } from './broll-moments.js';
import {
  keyWordIdea,
  listIdea,
  momentIdeas,
  type GraphicMoment,
  type LineInput,
} from './director-graphics.js';
import { mathIdea, sequenceIdea } from './director-layouts.js';
import type { BeatIdea, BrollRoute } from './director-types.js';
import { bareWord } from './word-kinds.js';

/**
 * Words that point at a public artifact (a post, a headline, an announcement): with a name in
 * the line, the receipt is the beat (b-roll-finder's "is there a real artifact behind this?").
 */
const RECEIPT_CUES = new Set(
  `claims claimed claim says said announced announces announcement tweeted posted wrote reported
  reports according headline headlines news launched launches released unveiled study survey
  confirmed confirms promised revealed`
    .split(/\s+/u)
    .filter((w) => w !== ''),
);

/** A personal opinion or aside: the person is the point (talking-head-b-roll's treatment A). */
const OPINION = /\b(?:here's the thing|i think|i believe|honestly|in my view|to me)\b/iu;

/** A picture phrase with transcript indexes. */
export interface LinePicture extends PicturePhrase {
  readonly startWord: number;
  readonly endWord: number;
}

export interface IdeaInput extends LineInput {
  readonly moments: readonly GraphicMoment[];
  /** Names and things in the line, from broll-moments' rules. */
  readonly pictures: readonly LinePicture[];
}

function receiptIdea(line: IdeaInput): BeatIdea | undefined {
  const cue = line.words.find((w) => RECEIPT_CUES.has(bareWord(w.text)));
  const names = line.pictures.filter((p) => p.kind === 'name');
  if (cue === undefined || names.length === 0) return undefined;
  const who = [...new Set(names.map((n) => n.query))].join(', ');
  return {
    route: 'receipt',
    treatment: 'cover',
    template: 'receipt-card',
    layout: 'full-screen',
    startWord: line.words[0]?.i ?? cue.i,
    endWord: line.words.at(-1)?.i ?? cue.i,
    query: `${who} ${bareWord(cue.text)}`,
    needs: `a public URL that shows it (X post, news story, official page about ${who}); its real text is fetched, never written`,
    onScreen: `a card with the real post or headline (source, date, link) about ${who}`,
    why: `"${bareWord(cue.text)}" points at a public claim: show the receipt`,
    timing: { kind: 'lead', note: 'the card enters 6 frames before the line' },
    score: 5,
  };
}

function pictureIdea(line: IdeaInput, picture: LinePicture): BeatIdea {
  const name = picture.kind === 'name';
  return {
    route: name ? 'entity' : 'stock',
    treatment: 'cover',
    template: 'photo',
    layout: 'full-screen',
    startWord: line.words[0]?.i ?? picture.startWord,
    endWord: Math.max(picture.endWord, line.words.at(-1)?.i ?? picture.endWord),
    query: picture.query,
    needs: name
      ? `a picture of ${picture.query}: your B-roll folder, an official image, or a CC0 photo`
      : `a photo of ${picture.query}: your B-roll folder first, then CC0 / public domain`,
    onScreen: `a photo of ${picture.query}, slow push-in`,
    why: name ? `names ${picture.query}: show the real thing` : `a concrete thing you can show`,
    timing: { kind: 'lead', note: `cuts in with the line, 6 frames early` },
    score: name ? 3 : 2,
  };
}

function opinion(line: IdeaInput): boolean {
  return OPINION.test(line.words.map((w) => w.text).join(' '));
}

/** A name the speaker says, as a key-word overlay: the fallback when no picture fits. */
function nameCard(line: IdeaInput): BeatIdea | undefined {
  const name = line.pictures.find((p) => p.kind === 'name' && p.query.length <= 24);
  if (name === undefined) return undefined;
  return {
    route: 'own-graphic',
    treatment: 'overlay',
    template: 'key-word',
    layout: 'lower-plate',
    startWord: name.startWord,
    endWord: line.words.at(-1)?.i ?? name.endWord,
    data: { word: name.query },
    onScreen: `the name "${name.query}"`,
    why: `names ${name.query}: the name on screen when no picture fits`,
    timing: { kind: 'sync', word: name.startWord, note: `appears on "${name.query}"` },
    score: 1,
  };
}

/** What a picture of the line would show: its latest concrete thing, else its latest name. */
export function pictureQuery(line: IdeaInput): string | undefined {
  const latest = [...line.pictures].reverse();
  return (latest.find((p) => p.kind === 'thing') ?? latest[0])?.query;
}

/** Every way the line could be shown, best first; empty when nothing in it can be shown. */
export function lineIdeas(line: IdeaInput, allowed: ReadonlySet<BrollRoute>): BeatIdea[] {
  const ideas = [
    receiptIdea(line),
    listIdea(line),
    mathIdea(line),
    sequenceIdea(line, pictureQuery(line)),
    ...momentIdeas(line, line.moments),
    // Latest first: a line's new information comes last ("in cinemas"), and ties keep this order.
    ...(opinion(line) ? [] : [...line.pictures].reverse().map((p) => pictureIdea(line, p))),
    nameCard(line),
    keyWordIdea(line),
  ].filter((idea): idea is BeatIdea => idea !== undefined && allowed.has(idea.route));
  return ideas.sort((a, b) => b.score - a.score || a.startWord - b.startWord);
}

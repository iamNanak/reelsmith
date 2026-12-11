import type { ResearchBeat, SearchTask, SearchTier } from './broll-research.js';

export interface TaskInput {
  readonly beats: readonly ResearchBeat[];
  readonly topic: string;
  /** Named products, companies or works the reel is about. */
  readonly subjects: readonly string[];
  /** ISO day the research runs. */
  readonly day: string;
}

type Draft = Omit<SearchTask, 'id'>;

const TRENDING_WINDOW_DAYS = 7;

function weekBefore(day: string): string {
  const at = Date.parse(day.slice(0, 10));
  if (Number.isNaN(at)) return day;
  return new Date(at - TRENDING_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
}

function quoted(text: string): string {
  return text.includes(' ') ? `"${text}"` : text;
}

/** A named thing alone; a plain noun tied to the reel's subject, so the search stays on topic. */
function beatTerm(beat: ResearchBeat, input: TaskInput): string {
  const subject = input.subjects[0] ?? input.topic;
  const { thing, named } = beat.mustShow;
  if (thing === '') return quoted(subject);
  return named ? quoted(thing) : `${quoted(subject)} ${thing}`;
}

function trending(input: TaskInput): Draft[] {
  const since = weekBefore(input.day);
  const names = input.subjects.length > 0 ? input.subjects : [input.topic];
  const hooks = input.beats.filter((b) => b.role === 'hook').map((b) => b.id);
  const lookFor =
    'Viral video posts this week (views, reposts): real footage of the thing itself for the first 5 s.';
  return [
    ...names.map((name): Draft => ({
      tier: 'trending',
      platform: 'x',
      query: `${quoted(name)} filter:videos since:${since}`,
      beats: hooks,
      lookFor,
    })),
    {
      tier: 'trending',
      platform: 'x',
      query: `${input.topic} filter:videos min_faves:500 since:${since}`,
      beats: hooks,
      lookFor,
    },
  ];
}

function official(beat: ResearchBeat, input: TaskInput): Draft[] {
  const term = beatTerm(beat, input);
  const verb = beat.mustShow.verb;
  return [
    {
      tier: 'official',
      platform: 'youtube',
      query: `${term} official trailer OR announcement`,
      beats: [beat.id],
      lookFor: `The maker's own channel: ${term} itself, not a re-upload.`,
    },
    {
      tier: 'official',
      platform: 'web',
      query: `${term} demo ${verb}`.trim(),
      beats: [beat.id],
      lookFor: `The company's own demo or screen recording showing ${verb || 'the claim'} happening.`,
    },
  ];
}

function creators(beat: ResearchBeat, input: TaskInput): Draft {
  const term = beatTerm(beat, input);
  return {
    tier: 'creators',
    platform: 'youtube',
    query: `${term} ${beat.mustShow.verb} reaction OR comparison OR test`.replace(/\s+/gu, ' '),
    beats: [beat.id],
    lookFor:
      "Creators' clips and side-by-side comparisons that show the effect itself (title names it).",
  };
}

function receipts(beat: ResearchBeat, input: TaskInput): Draft[] {
  const term = beatTerm(beat, input);
  const numbers = beat.mustShow.numbers.map((n) => quoted(n.text));
  const news: Draft = {
    tier: 'receipts',
    platform: 'news',
    query: [term, ...numbers].join(' '),
    beats: [beat.id],
    lookFor:
      numbers.length > 0
        ? `A first-hand source for ${numbers.join(', ')} (who said it, when).`
        : 'A dated report of the claim from the outlet that broke it.',
  };
  const post: Draft = {
    tier: 'receipts',
    platform: 'x',
    query: `${term} from:<official account>`,
    beats: [beat.id],
    lookFor: 'The launch post, release or real users posting about it, as a receipt card.',
  };
  return [news, post];
}

const TIER_ORDER: readonly SearchTier[] = ['trending', 'official', 'creators', 'receipts'];

function dedupe(drafts: readonly Draft[]): Draft[] {
  const seen = new Map<string, Draft>();
  for (const draft of drafts) {
    const key = `${draft.platform}|${draft.query.toLowerCase()}`;
    const before = seen.get(key);
    seen.set(
      key,
      before === undefined ? draft : { ...before, beats: [...before.beats, ...draft.beats] },
    );
  }
  return [...seen.values()];
}

/**
 * The searches for one reel in the method's order: X for what is trending this week first,
 * then official channels and the company's own demo, then creators and comparisons, then news
 * and receipts. The agent runs them with its own web tools; nothing is fetched here.
 */
export function searchTasks(input: TaskInput): SearchTask[] {
  const shown = input.beats.filter((b) => b.role !== 'context');
  const drafts = dedupe([
    ...trending(input),
    ...shown
      .filter((b) => b.mustShow.named || b.role === 'hook')
      .flatMap((b) => official(b, input)),
    ...input.beats.map((b) => creators(b, input)),
    ...shown.filter((b) => b.role === 'claim').flatMap((b) => receipts(b, input)),
  ]);
  const ordered = TIER_ORDER.flatMap((tier) => drafts.filter((d) => d.tier === tier));
  return ordered.map((d, n) => ({ id: `s${String(n + 1)}`, ...d }));
}

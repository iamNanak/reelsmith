import {
  buildTimeline,
  resolveAnchor,
  type EditPlan,
  type PlanIssue,
  type Timeline,
} from '@reelsmith/schema';
import { warn } from './limit-kit.js';
import { hookEndMs, type PacingFacts } from './pacing-issues.js';

/**
 * Loop warnings for short reels: a reel under 15 s replays straight into its opening, so it
 * should not end on a sign-off ("follow for more") or with a card still on screen; either one
 * makes the seam visible and breaks the loop. All times are output times, after cuts.
 */
export const LOOP_MAX_MS = 15_000;
/** How many of the last kept words are searched for a sign-off. */
const TAIL_WORDS = 6;
/** A visual or the hook card on screen this close to the end shows at the seam. */
const END_CLEAR_MS = 1000;
const SIGN_OFFS = [
  'follow for more',
  'like and subscribe',
  'link in bio',
  'comment below',
  'follow karo',
];
const HINT = 'End on the last spoken line so the reel loops into its opening.';

export function loopIssues(facts: PacingFacts): PlanIssue[] {
  const timeline = buildTimeline(facts.plan, facts.analysis);
  if (timeline.durationMs <= 0 || timeline.durationMs >= LOOP_MAX_MS) return [];
  const issues: PlanIssue[] = [];
  // No kept words only rules out a spoken sign-off; a card can still sit at the seam.
  const signOff = timeline.words.length === 0 ? undefined : signOffAtEnd(timeline);
  if (signOff !== undefined) {
    issues.push(
      breaker(
        `The reel ends on "${signOff}"; a reel under 15 s replays straight into its opening, and a sign-off shows the seam.`,
      ),
    );
  }
  const card = cardAtEnd(facts.plan, timeline);
  if (card !== undefined) {
    issues.push(
      breaker(
        `A ${card} is still on screen in the last second; the loop jumps from it back to the opening.`,
      ),
    );
  }
  return issues;
}

function breaker(message: string): PlanIssue {
  return warn({ code: 'LOOP_BREAKER', path: 'cuts' }, message, HINT);
}

const normalise = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

function signOffAtEnd(timeline: Timeline): string | undefined {
  const tail = ` ${normalise(
    timeline.words
      .slice(-TAIL_WORDS)
      .map((word) => word.text)
      .join(' '),
  )} `;
  return SIGN_OFFS.find((phrase) => tail.includes(` ${phrase} `));
}

function cardAtEnd(plan: EditPlan, timeline: Timeline): string | undefined {
  const from = timeline.durationMs - END_CLEAR_MS;
  const visual = (plan.visuals ?? []).some((v) => {
    const endMs = resolveAnchor(timeline, v.anchor)?.endMs;
    return endMs !== undefined && endMs > from;
  });
  if (visual) return 'visual';
  const hookEnd = hookEndMs(plan, timeline);
  return hookEnd !== undefined && hookEnd > from ? 'hook card' : undefined;
}

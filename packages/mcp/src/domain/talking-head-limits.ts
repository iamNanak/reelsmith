/*
 * Budgets from kurbaitaev/ghost-editor, SKILL.md and references/broll.md (talking-head B-roll
 * budgets, comic punch-ins, look-away rules).
 * Copyright (c) 2026 kurbaitaev. Licensed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Modified by Reelsmith: rewritten in TypeScript as plan warnings on our edit plan; inserts and
 * punch-ins are counted per reel; look-aways come from our face track (no eye landmarks).
 */
import type { CameraMove, EditPlan, PlanIssue } from '@reelsmith/schema';
import {
  seconds,
  TALKING_HEAD_LIMITS,
  warn,
  type LimitContext,
  type TalkingHeadFacts,
} from './limit-kit.js';
import { lookAwayIssues } from './look-aways.js';
import {
  CUTAWAY_LAYOUTS,
  faceSeenAt,
  reelTimeline,
  toSourceMs,
  visualWindows,
  type VisualWindow,
} from './reel-windows.js';

export { TALKING_HEAD_LIMITS, type TalkingHeadFacts, type TalkingHeadLimits } from './limit-kit.js';

const STEP_MS = 50;

/** Talking-head budgets as warnings; they never block a render and never change the plan. */
export function talkingHeadIssues(facts: TalkingHeadFacts): PlanIssue[] {
  const limits = { ...TALKING_HEAD_LIMITS, ...facts.limits };
  const timeline = reelTimeline(facts.plan, facts.analysis);
  const windows = visualWindows(facts.plan, timeline, facts.fullScreen);
  const context = { ...facts, limits, timeline, windows };
  return [
    ...shareIssues(context),
    ...countIssues(context),
    ...spacingIssues(context),
    ...lookAwayIssues(context),
  ];
}

function percent(share: number): string {
  return `${(share * 100).toFixed(0)} %`;
}

function listed(windows: readonly VisualWindow[]): string {
  return windows.map((w) => `visuals[${String(w.index)}] (${w.id})`).join(', ');
}

interface Shares {
  readonly covered: number;
  readonly face: number;
}

/** Shares of the reel under full-screen visuals and with the face on screen, every 50 ms. */
function shares(context: LimitContext, full: readonly VisualWindow[]): Shares {
  const { timeline } = context;
  let covered = 0;
  let face = 0;
  let steps = 0;
  for (let t = 0; t < timeline.durationMs; t += STEP_MS) {
    steps += 1;
    const hidden = full.some((w) => t >= w.range.startMs && t < w.range.endMs);
    const sourceMs = hidden ? undefined : toSourceMs(timeline, t);
    covered += Number(hidden);
    face += Number(sourceMs !== undefined && faceSeenAt(context.faceTrack, sourceMs));
  }
  return { covered: covered / steps, face: face / steps };
}

function shareIssues(context: LimitContext): PlanIssue[] {
  const { timeline, windows, limits } = context;
  if (timeline.durationMs <= 0) return [];
  const full = windows.filter((w) => w.layout === 'full-screen');
  const share = shares(context, full);
  const issues: PlanIssue[] = [];
  if (share.covered > limits.maxFullScreenShare) {
    issues.push(
      warn(
        { code: 'FULL_SCREEN_SHARE_HIGH', path: 'visuals' },
        `Full-screen visuals cover ${percent(share.covered)} of the reel; a talking head keeps them at or under ${percent(limits.maxFullScreenShare)}.`,
        `Shorten them, or switch some to layout split, lower-plate or behind-speaker so the face stays on screen: ${listed(full)}.`,
      ),
    );
  }
  if (share.face < limits.minFaceShare) {
    issues.push(
      warn(
        { code: 'FACE_SHARE_LOW', path: 'visuals' },
        `The speaker's face is on screen ${percent(share.face)} of the reel; a talking head wants at least ${percent(limits.minFaceShare)}.`,
        full.length > 0
          ? `Cover less: shorten or drop full-screen visuals (${listed(full)}).`
          : 'The face track often loses the face: cut the stretches where the speaker turns away.',
      ),
    );
  }
  return issues;
}

/**
 * The comic punch-ins (a sudden jump closer) the cap counts; slow zooms and short punch/hit
 * accents (the plan caps those at three itself) do not count.
 */
export function comicPunchIns(plan: EditPlan): CameraMove[] {
  return (plan.camera?.moves ?? []).filter((move) => move.kind === 'punch-in');
}

function countIssues({ plan, windows, limits }: LimitContext): PlanIssue[] {
  const issues: PlanIssue[] = [];
  if (windows.length > limits.maxInserts) {
    issues.push(
      warn(
        { code: 'INSERTS_TOO_MANY', path: 'visuals' },
        `${String(windows.length)} visuals in one reel; a talking head carries at most ${String(limits.maxInserts)}.`,
        `Keep the ${String(limits.maxInserts)} that land on the hook, a number and the twist; drop the rest.`,
      ),
    );
  }
  const punches = comicPunchIns(plan);
  if (punches.length > limits.maxPunchIns) {
    issues.push(
      warn(
        { code: 'PUNCH_INS_TOO_MANY', path: 'camera.moves' },
        `${String(punches.length)} punch-ins; more than ${String(limits.maxPunchIns)} per reel reads as a zoom on every cut.`,
        `Keep ${String(limits.maxPunchIns)} (the hook, the twist, the biggest beat): ${punches.map((m) => m.id).join(', ')}.`,
      ),
    );
  }
  return issues;
}

function spacingIssues({ windows, limits }: LimitContext): PlanIssue[] {
  const hook = windows
    .filter((w) => w.range.startMs < limits.hookMs)
    .map((w) =>
      warn(
        { code: 'HOOK_COVERED', path: `visuals[${String(w.index)}].anchor` },
        `Visual ${w.id} starts at ${seconds(w.range.startMs)}, inside the first ${seconds(limits.hookMs)}: the hook needs the speaker alone.`,
        'Anchor it to a word after the first second.',
      ),
    );
  const cutaways = windows
    .filter((w) => CUTAWAY_LAYOUTS.has(w.layout))
    .sort((a, b) => a.range.startMs - b.range.startMs);
  const close = cutaways.slice(1).flatMap((w, k) => {
    const gap = w.range.startMs - (cutaways[k]?.range.endMs ?? 0);
    return gap < limits.minFaceBetweenMs
      ? [
          warn(
            { code: 'CUTAWAYS_TOO_CLOSE', path: `visuals[${String(w.index)}]` },
            `Visual ${w.id} comes ${seconds(Math.max(0, gap))} after the previous cutaway; leave at least ${seconds(limits.minFaceBetweenMs)} of the face between them.`,
            'Move it to a later word, make it a lower-plate, or drop it.',
          ),
        ]
      : [];
  });
  return [...hook, ...close];
}

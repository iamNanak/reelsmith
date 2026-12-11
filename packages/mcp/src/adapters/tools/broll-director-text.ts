import type { SourcedBeat } from '../../application/source-broll.js';
import type { RhythmIssue } from '../../domain/broll-rhythm.js';
import type { StoredBrollPlan } from '../../domain/broll-plan-record.js';
import type { BeatIdea, DirectorBeat } from '../../domain/director-types.js';
import { shortTitle } from '../../domain/broll-plan.js';
import { planStages } from '../../domain/director-stages.js';

const s = (ms: number) => (ms / 1000).toFixed(1);
const cell = (text: string) => text.replace(/\|/gu, '/').replace(/\s+/gu, ' ').trim();

function shown(idea: BeatIdea | undefined, beat: DirectorBeat): string {
  if (idea === undefined) return beat.why.startsWith('continues') ? `(${beat.why})` : 'the speaker';
  return idea.needs === undefined ? idea.onScreen : `${idea.onScreen} — needs ${idea.needs}`;
}

function timing(idea: BeatIdea | undefined): string {
  return idea === undefined ? '' : `${idea.timing.kind}: ${idea.timing.note}`;
}

function row(beat: DirectorBeat): string {
  const idea = beat.idea;
  const route = idea === undefined ? '' : idea.route;
  const what = idea === undefined ? '' : `${idea.template} ${idea.layout}`;
  return `| ${beat.id} | ${s(beat.startMs)}–${s(beat.endMs)} | ${cell(beat.text)} | ${beat.treatment} | ${route} | ${cell(`${what} ${shown(idea, beat)}`)} | ${cell(timing(idea))} | ${cell(beat.why)} |`;
}

function altLines(beat: DirectorBeat): string[] {
  return (beat.alternatives ?? []).map(
    (alt, k) =>
      `    ${beat.id} alt ${String(k + 1)}: ${alt.treatment} ${alt.route} ${alt.template} — ${alt.onScreen}${alt.needs === undefined ? '' : ` (needs ${alt.needs})`}`,
  );
}

export function issueLines(issues: readonly RhythmIssue[]): string[] {
  return issues.map((i) => `  ${i.severity === 'error' ? '✗' : '⚠'} ${i.code}: ${i.message}`);
}

export function shareLine(plan: Pick<StoredBrollPlan, 'shares' | 'durationMs'>): string {
  const { speakerMs, overlayMs, coverMs } = plan.shares;
  const stageMs = plan.shares.stageMs ?? 0;
  const stages = stageMs > 0 ? `, stages ${s(stageMs)} s` : '';
  return `${s(plan.durationMs)} s: speaker alone ${s(speakerMs)} s, overlays/splits ${s(overlayMs)} s, covers ${s(coverMs)} s${stages}`;
}

/** Documentary: the stages to add once the table is approved. */
function stageLines(plan: StoredBrollPlan): string[] {
  const stages = planStages(plan.beats);
  if (stages.length === 0) return [];
  const ids = stages.map((stage) => stage.id).join(', ');
  return [
    `stages (${String(stages.length)}): ${ids}: the speaker cut out small on white under each card; source_broll returns their add_stage commands once the card is ready`,
  ];
}

function rhythmOk(plan: StoredBrollPlan): string {
  if (plan.cadence.stages === true)
    return 'rhythm: opens and closes on the speaker, a new picture or stage every beat (1.5–3 s)';
  return 'rhythm: opens and closes on the speaker, covers 2.5–7 s, nothing back to back';
}

/** The plan as a table for approval: time, words, treatment, route, what is on screen, timing, why. */
function planTable(plan: StoredBrollPlan): string[] {
  return [
    '| beat | time (s) | words | treatment | route | on screen | timing | why |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...plan.beats.map(row),
  ];
}

export function planLines(plan: StoredBrollPlan): string[] {
  const alts = plan.beats.flatMap(altLines);
  return [
    `planBrollId: ${plan.id}`,
    `analysisId: ${plan.analysisId}`,
    ...(plan.planId === undefined ? [] : [`planId: ${plan.planId}`]),
    ...planTable(plan),
    shareLine(plan),
    ...(plan.issues.length === 0 ? [rhythmOk(plan)] : ['rhythm:', ...issueLines(plan.issues)]),
    ...stageLines(plan),
    ...(alts.length === 0 ? [] : ['alternatives (approve with { id, alt }):', ...alts]),
    'picture beats search the spoken words: in source_broll give each a stricter query (the setting and the thing, e.g. "cinema audience seats" for "the audience") and look at every preview before picking.',
    'generate (AI image or video B-roll): available later; off, never chosen.',
  ];
}

function matchNote(beat: SourcedBeat, k: number): string {
  const n = beat.matches?.[k];
  if (n === undefined) return '';
  return n === 0 ? ' [names none of the words]' : ` [names ${String(n)} of the words]`;
}

function candidateLines(beat: SourcedBeat): string[] {
  return (beat.candidates ?? []).map(
    (c, k) =>
      `     ${'abcde'[k] ?? String(k)}. ${c.id} "${shortTitle(c.title)}"${c.creator === undefined ? '' : ` by ${c.creator}`}, ${c.licence}${c.source === 'folder' ? ' (your B-roll folder: user-folder route)' : ''}${matchNote(beat, k)}`,
  );
}

function shotLines(beat: SourcedBeat): string[] {
  const visuals = [beat.visual, ...(beat.more ?? [])];
  return (beat.shots ?? []).map((shot, k) => {
    const v = visuals[k];
    const words =
      v === undefined ? '' : ` words ${String(v.anchor.startWord)}–${String(v.anchor.endWord)}`;
    const from = (v?.data as { startMs?: number } | undefined)?.startMs ?? shot.startMs;
    return `     ${'abcdefgh'[k] ?? String(k)}.${words}: ${shot.id} from ${s(from)} s (shot ${s(shot.startMs)}–${s(shot.endMs)} s)`;
  });
}

/** One beat's sourcing result. */
export function sourcedLines(beat: SourcedBeat): string[] {
  const searched = beat.query === undefined ? '' : ` (searched "${beat.query}")`;
  const what = beat.shots === undefined ? beat.idea.template : 'footage';
  const head = `  ${beat.beat.id} ${beat.idea.route} ${what}: ${beat.status}${searched}`;
  const receipt =
    beat.receipt === undefined
      ? []
      : [
          `     receipt: ${beat.receipt.source}${beat.receipt.author === undefined ? '' : `, ${beat.receipt.author}`}${beat.receipt.publishedAt === undefined ? '' : `, ${beat.receipt.publishedAt}`} (${beat.receipt.method}) ${beat.receipt.url}; record ${beat.receipt.recordPath ?? 'none'}`,
        ];
  const message = beat.message === undefined ? [] : [`     ${beat.message}`];
  return [head, ...receipt, ...message, ...shotLines(beat), ...candidateLines(beat)];
}

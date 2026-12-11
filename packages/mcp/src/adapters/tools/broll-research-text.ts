import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Services } from '../../application/services.js';
import { candidateCoverage } from '../../domain/broll-candidates.js';
import type {
  BrollWindow,
  Candidate,
  ResearchBeat,
  ResearchRecord,
  SearchTask,
} from '../../domain/broll-research.js';
import type { BrollResearchKit } from '../../ports/broll-research.port.js';
import { errorResult } from './tool-kit.js';

/** Runs a research tool with its kit, or answers why there is none. */
export async function withKit(
  services: Services,
  run: (kit: BrollResearchKit) => Promise<CallToolResult>,
): Promise<CallToolResult> {
  const kit = kitOf(services);
  return kit.ok ? run(kit.value) : errorResult(kit.error);
}

function kitOf(services: Services): Result<BrollResearchKit, EngineError> {
  if (services.brollResearch !== undefined) return ok(services.brollResearch);
  return err(
    engineError(
      'BROLL_RESEARCH_OFF',
      'B-roll research is not set up in this server.',
      'Use plan_broll and source_broll instead.',
    ),
  );
}

export function beatLine(beat: ResearchBeat): string {
  const { thing, verb, numbers } = beat.mustShow;
  const show = [
    thing === '' ? undefined : `thing: ${thing}`,
    verb === '' ? undefined : `verb: ${verb}`,
    ...numbers.map((n) => `number: ${n.text} (needs its source)`),
  ].filter((part): part is string => part !== undefined);
  const secs = `${(beat.startMs / 1000).toFixed(1)}–${(beat.endMs / 1000).toFixed(1)} s`;
  return `${beat.id} [${beat.role}] ${secs} words ${String(beat.startWord)}–${String(beat.endWord)} "${beat.text}" → must show ${show.join('; ') || 'the scene'}`;
}

export function taskLine(task: SearchTask): string {
  const beats = task.beats.length === 0 ? '' : ` (${task.beats.join(', ')})`;
  return `${task.id} [${task.tier}] ${task.platform}: ${task.query}${beats}: ${task.lookFor}`;
}

export function candidateLine(c: Candidate): string {
  const flags = c.flags.length === 0 ? '' : ` flags: ${c.flags.join(', ')}`;
  const notes = c.notes.length === 0 ? '' : ` (${c.notes.join('; ')})`;
  return `${c.id} → ${c.beat} [${c.use}] ${c.creator} · ${c.title} · ${c.source}${flags}${notes}`;
}

export function coverageLine(record: ResearchRecord): string {
  const cov = candidateCoverage(record.beats, record.candidates);
  const parts = [
    `${String(cov.distinct)} of ${String(cov.goal)} distinct clips`,
    cov.hookReady
      ? 'hook has trending footage that shows the claim'
      : 'hook still needs trending real footage (first 5 s)',
    cov.claimBeatsWithout.length === 0
      ? 'every claim beat has footage that proves it'
      : `claim beats without proof: ${cov.claimBeatsWithout.join(', ')}`,
  ];
  return `coverage: ${parts.join('; ')}`;
}

export function windowLine(w: BrollWindow): string {
  const r = w.region;
  const crop = `crop x ${r.x0.toFixed(2)}–${r.x1.toFixed(2)}, y ${r.y0.toFixed(2)}–${r.y1.toFixed(2)}, cx ${w.cx.toFixed(2)} → ${String(w.size[0])}×${String(w.size[1])} at ${String(w.scale)}x`;
  const why = [...w.problems, ...w.notes];
  return `${w.id} ${w.candidate} → ${w.beat} ${w.inSec.toFixed(2)}–${w.outSec.toFixed(2)} s: ${w.verdict.toUpperCase()}; ${crop}${why.length === 0 ? '' : ` (${why.join('; ')})`}`;
}

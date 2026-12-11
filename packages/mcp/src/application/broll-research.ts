import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { checkCandidate, type CandidateInput } from '../domain/broll-candidates.js';
import { liveWords } from '../domain/broll-plan.js';
import {
  researchIdFromHash,
  type Candidate,
  type ResearchBeat,
  type ResearchRecord,
} from '../domain/broll-research.js';
import { researchBeats } from '../domain/broll-research-beats.js';
import { searchTasks } from '../domain/broll-research-tasks.js';
import { canonicalJson } from '../domain/plan-input.js';
import type { BrollResearchKit } from '../ports/broll-research.port.js';
import type { Clock } from '../ports/clock.port.js';
import type { FileInspector, Hasher, WorkStore } from '../ports/work-store.port.js';

export interface ResearchDeps {
  readonly work: WorkStore;
  readonly hasher: Hasher;
  readonly clock: Clock;
  readonly files: FileInspector;
  readonly config: { readonly brollDir: string };
  readonly kit: BrollResearchKit;
}

/** The agent's correction of a beat's must-show, when the rules missed the thing or verb. */
interface BeatFix {
  readonly id: string;
  readonly thing?: string | undefined;
  readonly verb?: string | undefined;
  readonly role?: ResearchBeat['role'] | undefined;
}

export interface StartResearchRequest {
  readonly analysisId: string;
  readonly planId?: string | undefined;
  readonly topic: string;
  readonly subjects: readonly string[];
  readonly fixes?: readonly BeatFix[] | undefined;
}

async function planOf(deps: ResearchDeps, planId?: string) {
  return planId === undefined ? ok(undefined) : deps.work.loadPlan(planId);
}

function applyFixes(beats: readonly ResearchBeat[], fixes: readonly BeatFix[]): ResearchBeat[] {
  return beats.map((beat) => {
    const fix = fixes.find((f) => f.id === beat.id);
    if (fix === undefined) return beat;
    const mustShow = {
      ...beat.mustShow,
      ...(fix.thing === undefined ? {} : { thing: fix.thing, named: true }),
      ...(fix.verb === undefined ? {} : { verb: fix.verb }),
    };
    return { ...beat, mustShow, ...(fix.role === undefined ? {} : { role: fix.role }) };
  });
}

function recordOf(
  fresh: {
    req: StartResearchRequest;
    id: string;
    day: string;
    beats: ResearchBeat[];
    tasks: ResearchRecord['tasks'];
  },
  kept: ResearchRecord | undefined,
): ResearchRecord {
  const { req } = fresh;
  return {
    version: 1,
    id: fresh.id,
    analysisId: req.analysisId,
    ...(req.planId === undefined ? {} : { planId: req.planId }),
    topic: req.topic,
    subjects: req.subjects,
    day: fresh.day,
    beats: fresh.beats,
    tasks: fresh.tasks,
    candidates: kept?.candidates ?? [],
    windows: kept?.windows ?? [],
    ...(kept?.approval === undefined ? {} : { approval: kept.approval }),
    downloads: kept?.downloads ?? [],
  };
}

/** The beat brief and ordered search tasks for one reel, saved as a research record. */
export async function startResearch(
  deps: ResearchDeps,
  req: StartResearchRequest,
): Promise<Result<ResearchRecord, EngineError>> {
  const stored = await deps.work.loadAnalysis(req.analysisId);
  if (!stored.ok) return stored;
  const plan = await planOf(deps, req.planId);
  if (!plan.ok) return plan;
  const words = liveWords(stored.value.analysis.transcript.words, plan.value);
  const beats = applyFixes(researchBeats(words), req.fixes ?? []);
  const day = deps.clock.isoNow().slice(0, 10);
  const tasks = searchTasks({ beats, topic: req.topic, subjects: req.subjects, day });
  const { analysisId, planId, topic, subjects } = req;
  const body = { analysisId, planId, topic, subjects, day, beats };
  const id = researchIdFromHash(deps.hasher.sha256Hex(canonicalJson(body)));
  const before = await deps.kit.store.load(id);
  const record = recordOf({ req, id, day, beats, tasks }, before.ok ? before.value : undefined);
  const saved = await deps.kit.store.save(record);
  return saved.ok ? ok(record) : saved;
}

/** `folder:<path>` from find_broll, a path in the B-roll folder, or a URL as given. */
function sourceOf(deps: ResearchDeps, input: CandidateInput): string {
  if (input.platform !== 'file' || !input.source.startsWith('folder:')) return input.source;
  const inside = input.source.slice('folder:'.length).replace(/^[/\\]+/u, '');
  return `${deps.config.brollDir.replace(/[/\\]+$/u, '')}/${inside}`;
}

async function fileProblem(deps: ResearchDeps, path: string): Promise<EngineError | undefined> {
  const facts = await deps.files.inspect(path);
  return facts.ok ? undefined : facts.error;
}

function unknownBeat(record: ResearchRecord, id: string): EngineError {
  return engineError(
    'BROLL_BEAT_UNKNOWN',
    `Beat "${id}" is not in ${record.id}.`,
    `Use a beat id from research_broll: ${record.beats.map((b) => b.id).join(', ')}.`,
  );
}

/** Each candidate checked against its beat and everything logged before it, then saved. */
export async function logCandidates(
  deps: ResearchDeps,
  req: { readonly researchId: string; readonly candidates: readonly CandidateInput[] },
): Promise<Result<{ record: ResearchRecord; added: Candidate[] }, EngineError>> {
  const loaded = await deps.kit.store.load(req.researchId);
  if (!loaded.ok) return loaded;
  const record = loaded.value;
  const all: Candidate[] = [...record.candidates];
  const added: Candidate[] = [];
  for (const raw of req.candidates) {
    const beat = record.beats.find((b) => b.id === raw.beat);
    if (beat === undefined) return err(unknownBeat(record, raw.beat));
    const input = { ...raw, source: sourceOf(deps, raw) };
    const missing = input.platform === 'file' ? await fileProblem(deps, input.source) : undefined;
    if (missing !== undefined) return err(missing);
    const candidate = checkCandidate({ input, beat, before: all, day: record.day });
    all.push(candidate);
    added.push(candidate);
  }
  const next = { ...record, candidates: all };
  const saved = await deps.kit.store.save(next);
  return saved.ok ? ok({ record: next, added }) : saved;
}

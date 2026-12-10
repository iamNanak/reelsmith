import {
  engineError,
  err,
  ok,
  type EditPlan,
  type EngineError,
  type PlanIssue,
  type Result,
} from '@reelsmith/schema';
import type { BrollMedia, BrollMediaMap, BrollProbe } from '../ports/broll-probe.port.js';
import type { FileInspector } from '../ports/work-store.port.js';

export interface BrollMediaDeps {
  readonly files: FileInspector;
  readonly probe: BrollProbe;
}

export interface BrollMediaFound {
  readonly media: BrollMediaMap;
  readonly issues: PlanIssue[];
}

/** The inspector speaks of clips; for B-roll it is a picture (or, later, a video). */
function asBrollError(error: EngineError): EngineError {
  if (error.code === 'CLIP_NOT_FOUND') {
    return engineError(
      'BROLL_FILE_NOT_FOUND',
      error.message,
      'Check the path; drag the picture into the chat to paste its exact path.',
    );
  }
  if (error.code === 'NOT_A_FILE' || error.code === 'CLIP_NOT_READABLE') {
    const message = error.message.replace('not a video file', 'not a picture');
    const hint = error.hint?.replace(
      'Or move the clip to ~/Movies.',
      'Or move the picture to ~/Pictures.',
    );
    const tidy = error.code === 'NOT_A_FILE' ? 'Pass the path of the picture itself.' : hint;
    return engineError('BROLL_NOT_READABLE', message, tidy);
  }
  return error;
}

/** Inspects, then probes, one file: its facts or the error every item on it gets. */
async function probeOne(
  deps: BrollMediaDeps,
  path: string,
): Promise<Result<BrollMedia, EngineError>> {
  const facts = await deps.files.inspect(path);
  if (!facts.ok) return err(asBrollError(facts.error));
  const { realPath, sizeBytes, mtimeMs } = facts.value;
  return deps.probe.probe({ path: realPath, sizeBytes, mtimeMs });
}

function issueAt(error: EngineError, at: number): PlanIssue {
  const issue: PlanIssue = {
    severity: 'error',
    code: error.code,
    path: `broll[${String(at)}].path`,
    message: error.message,
  };
  return error.hint === undefined ? issue : { ...issue, hint: error.hint };
}

/**
 * Every B-roll file of the plan, probed (decision 0014): facts by B-roll id for the checks and
 * the render, and an error issue at `broll[i].path` for each item whose file cannot be used.
 * Each path is inspected and probed once, however many items use it. Nothing is cached between
 * calls, so a file deleted or changed since plan_edit is seen at render.
 */
export async function brollMediaFor(
  deps: BrollMediaDeps,
  plan: EditPlan,
): Promise<BrollMediaFound> {
  const items = plan.broll ?? [];
  const paths = [...new Set(items.map((item) => item.path))];
  const probed = await Promise.all(paths.map((path) => probeOne(deps, path)));
  const byPath = new Map(paths.map((path, i) => [path, probed[i]]));
  const media: Record<string, BrollMedia> = {};
  const issues: PlanIssue[] = [];
  items.forEach((item, at) => {
    const found = byPath.get(item.path);
    if (found === undefined) return;
    if (found.ok) media[item.id] = found.value;
    else issues.push(issueAt(found.error, at));
  });
  return { media, issues };
}

/**
 * The media render draws, probed again at render time. The first error (a file deleted or
 * unreadable since plan_edit) fails the render with its code, naming the item's path.
 */
export async function brollMediaForRender(
  deps: BrollMediaDeps,
  plan: EditPlan,
): Promise<Result<BrollMediaMap, EngineError>> {
  const { media, issues } = await brollMediaFor(deps, plan);
  const first = issues.find((issue) => issue.severity === 'error');
  if (first === undefined) return ok(media);
  return err(engineError(first.code, `${first.message} (at ${first.path})`, first.hint));
}

import {
  brollSources,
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

const PRIVACY_HINT =
  'Open System Settings → Privacy & Security → Files and Folders (or Full Disk Access) and allow the app that runs Reelsmith (Claude, Terminal, Codex…) to read that folder, then try again. Or move the picture to ~/Pictures.';

/**
 * The inspector's errors in B-roll words. Its CLIP_NOT_READABLE comes with a hint only for a
 * macOS privacy block; any other read failure has none and keeps the inspector's reason.
 */
function asBrollError(path: string, error: EngineError): EngineError {
  switch (error.code) {
    case 'CLIP_NOT_FOUND':
      return engineError(
        'BROLL_FILE_NOT_FOUND',
        `There is no B-roll picture at ${path}.`,
        'Check the path; drag the picture into the chat to paste its exact path.',
      );
    case 'NOT_A_FILE':
      return engineError(
        'BROLL_NOT_READABLE',
        `B-roll picture ${path} is a folder, not a picture.`,
        'Pass the path of the picture file itself.',
      );
    case 'CLIP_NOT_READABLE':
      return error.hint === undefined
        ? engineError(
            'BROLL_NOT_READABLE',
            `Cannot read the B-roll picture ${path}: ${error.message}`,
          )
        : engineError(
            'BROLL_NOT_READABLE',
            `macOS did not let Reelsmith read the B-roll picture ${path}.`,
            PRIVACY_HINT,
          );
    default:
      return error;
  }
}

/** Inspects, then probes, one file: its facts or the error every item on it gets. */
async function probeOne(
  deps: BrollMediaDeps,
  file: { readonly path: string; readonly signal: AbortSignal | undefined },
): Promise<Result<BrollMedia, EngineError>> {
  const { path, signal } = file;
  const facts = await deps.files.inspect(path);
  if (!facts.ok) return err(asBrollError(path, facts.error));
  const { realPath, sizeBytes, mtimeMs } = facts.value;
  const req = { path: realPath, sizeBytes, mtimeMs };
  return deps.probe.probe(signal === undefined ? req : { ...req, signal });
}

/** Files inspected and probed at once: each is an ffprobe, or a sips conversion for a HEIC. */
const PROBE_CONCURRENCY = 4;

/** `run` over every item, at most PROBE_CONCURRENCY at a time; results in item order. */
async function mapLimited<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const at = next;
      next += 1;
      out[at] = await run(items[at] as T);
    }
  };
  const count = Math.min(PROBE_CONCURRENCY, items.length);
  await Promise.all(Array.from({ length: count }, worker));
  return out;
}

function issueAt(error: EngineError, path: string): PlanIssue {
  const issue: PlanIssue = {
    severity: 'error',
    code: error.code,
    path,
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
  signal?: AbortSignal,
): Promise<BrollMediaFound> {
  const items = plan.broll ?? [];
  const paths = [...new Set(items.flatMap((item) => brollSources(item).map((src) => src.path)))];
  const probed = await mapLimited(paths, (path) => probeOne(deps, { path, signal }));
  const byPath = new Map(paths.map((path, i) => [path, probed[i]]));
  const media: Record<string, BrollMedia> = {};
  const issues: PlanIssue[] = [];
  items.forEach((item, at) => {
    brollSources(item).forEach((source, n) => {
      const found = byPath.get(source.path);
      if (found === undefined) return;
      // Extra pictures of a sandwich or grid are filed under id#n (schema brollSources).
      if (found.ok) media[source.key] = found.value;
      else
        issues.push(
          issueAt(
            found.error,
            n === 0
              ? `broll[${String(at)}].path`
              : `broll[${String(at)}].extraPaths[${String(n - 1)}]`,
          ),
        );
    });
  });
  return { media, issues };
}

/**
 * The media render draws, probed again at render time. The first error (a file deleted or
 * unreadable since plan_edit) fails the render with its code, naming the item's path. The
 * render's cancel signal reaches each probe, so a long HEIC conversion stops with it.
 */
export async function brollMediaForRender(
  deps: BrollMediaDeps,
  plan: EditPlan,
  signal?: AbortSignal,
): Promise<Result<BrollMediaMap, EngineError>> {
  const { media, issues } = await brollMediaFor(deps, plan, signal);
  const first = issues.find((issue) => issue.severity === 'error');
  if (first === undefined) return ok(media);
  return err(engineError(first.code, `${first.message} (at ${first.path})`, first.hint));
}

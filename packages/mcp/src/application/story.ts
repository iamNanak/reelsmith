import { DEFAULT_WPM, paceScript } from '@reelsmith/analyze';
import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import type { Job, StoryJobInput } from '../domain/job.js';
import { canonicalJson } from '../domain/plan-input.js';
import { resolveUserPath } from '../domain/resolve-user-path.js';
import {
  checkScriptLength,
  storyFileName,
  storyIdFromHash,
  storyPalette,
} from '../domain/story.js';
import type { StyleCatalog } from '../ports/catalog.port.js';
import type { FileFacts, FileInspector, Hasher, WorkStore } from '../ports/work-store.port.js';
import type { JobQueue } from './job-queue.js';

export interface StoryDeps {
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly work: WorkStore;
  readonly queue: JobQueue;
  readonly styles: StyleCatalog;
  readonly homeDir: string;
}

export interface StoryRequest {
  readonly script: string;
  readonly title?: string | undefined;
  /** Words per minute, 120–220 (default 160); ignored with a voiceover. */
  readonly pace?: number | undefined;
  /** The user's own recording; word times then come from it (whisper), not the pace. */
  readonly voiceoverPath?: string | undefined;
  readonly styleId?: string | undefined;
}

/**
 * Starts (or finds) the work that turns a script into a backdrop clip plus an analysis.
 * Everything that can be wrong with the request is checked here, before queueing. The same
 * script, title, pace, palette and voiceover file map to the same job, so asking twice is free.
 */
export async function submitStory(
  deps: StoryDeps,
  req: StoryRequest,
): Promise<Result<Job, EngineError>> {
  const checked = await checkRequest(deps, req);
  if (!checked.ok) {
    return checked;
  }
  const { voiceover } = checked.value;
  const colors = storyPalette(req.styleId).colors;
  const timing =
    voiceover === undefined
      ? { wpm: req.pace ?? DEFAULT_WPM }
      : { voiceover: [voiceover.realPath, voiceover.sizeBytes, voiceover.mtimeMs] };
  const identity = { v: 1, script: req.script, title: req.title ?? '', colors, ...timing };
  const storyId = storyIdFromHash(deps.hasher.sha256Hex(canonicalJson(identity)));
  const story: StoryJobInput = {
    storyId,
    script: req.script,
    fileName: storyFileName(req.title, req.script),
    colors,
    ...(voiceover === undefined
      ? { wpm: req.pace ?? DEFAULT_WPM }
      : { voiceoverPath: voiceover.realPath }),
  };
  const key = `story:${storyId}`;
  const existing = await deps.queue.findReusable(key);
  const stale = existing?.state === 'succeeded' && !(await analysisExists(deps.work, existing));
  return ok(await deps.queue.submit({ kind: 'story', key, input: { story }, force: stale }));
}

async function checkRequest(
  deps: StoryDeps,
  req: StoryRequest,
): Promise<Result<{ voiceover?: FileFacts }, EngineError>> {
  const length = checkScriptLength(req.script);
  if (!length.ok) {
    return length;
  }
  const style = await checkStyle(deps.styles, req.styleId);
  if (!style.ok) {
    return style;
  }
  if (req.voiceoverPath === undefined) {
    // Fail fast on a pace out of range, nothing to read, or a story past 3 minutes.
    const paced = paceScript(req.script, { wpm: req.pace ?? DEFAULT_WPM });
    return paced.ok ? ok({}) : paced;
  }
  const resolved = resolveUserPath(req.voiceoverPath, deps.homeDir);
  const facts = resolved.ok ? await deps.files.inspect(resolved.value) : resolved;
  return facts.ok ? ok({ voiceover: facts.value }) : facts;
}

async function checkStyle(
  styles: StyleCatalog,
  styleId: string | undefined,
): Promise<Result<void, EngineError>> {
  if (styleId === undefined) {
    return ok(undefined);
  }
  const ids = (await styles.listStyles()).map((style) => style.id);
  if (ids.includes(styleId)) {
    return ok(undefined);
  }
  return err(
    engineError(
      'STYLE_NOT_FOUND',
      `There is no style "${styleId}".`,
      ids.length === 0
        ? 'No styles are installed; leave styleId out, or set REELSMITH_STYLES_DIR.'
        : `Use one of: ${ids.join(', ')} (list_assets shows them).`,
    ),
  );
}

async function analysisExists(work: WorkStore, job: Job): Promise<boolean> {
  const id = job.result?.analysisId;
  return id !== undefined && (await work.loadAnalysis(id)).ok;
}

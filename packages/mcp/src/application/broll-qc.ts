import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { FULL_REGION, sourceSizeAt } from '../domain/broll-crop.js';
import { pixelQc, type QcSamples } from '../domain/broll-qc.js';
import {
  holds,
  type BrollWindow,
  type Candidate,
  type CropRegion,
  type ResearchRecord,
} from '../domain/broll-research.js';
import { judgeWindow, sampleTimesMs, type Eyes } from '../domain/broll-window.js';
import type { BrollResearchKit, MediaShape } from '../ports/broll-research.port.js';
import type { FrameGrabber, Still } from '../ports/frame-grabber.port.js';

export interface QcDeps {
  readonly kit: BrollResearchKit;
  readonly grabber: FrameGrabber;
}

export interface WindowPick {
  readonly candidate: string;
  readonly beat: string;
  readonly inSec: number;
  readonly outSec: number;
  readonly cx?: number | undefined;
  readonly region?: CropRegion | undefined;
  readonly eyes?: Eyes | undefined;
}

export interface CheckedWindow {
  readonly window: BrollWindow;
  /** Frames 0, mid and last of the window, for the agent to look at. */
  readonly stills: readonly Still[];
}

interface Footage {
  readonly path: string;
  /** Source seconds at the file's start (a section starts mid-video). */
  readonly offsetSec: number;
  /** A low-res proxy: the crop's scale is judged at the download height. */
  readonly proxy: boolean;
}

const QC_WIDTH = 192;

function footageFor(record: ResearchRecord, c: Candidate, pick: WindowPick): Footage | undefined {
  const section = record.downloads.find(
    (d) => d.kind === 'section' && holds(d, { ...pick, candidate: c.id }),
  );
  if (section !== undefined)
    return { path: section.path, offsetSec: section.fromSec ?? 0, proxy: false };
  if (c.platform === 'file') return { path: c.source, offsetSec: 0, proxy: false };
  const proxy = record.downloads.find((d) => d.candidate === c.id && d.kind === 'proxy');
  return proxy === undefined ? undefined : { path: proxy.path, offsetSec: 0, proxy: true };
}

function noFootage(c: Candidate): EngineError {
  return engineError(
    'BROLL_NO_PROXY',
    `${c.id} has no proxy or file on this computer to pick moments on.`,
    `Call plan_broll_download with kind "proxy" and candidates ["${c.id}"], show the list to the user, and download_broll after they approve.`,
  );
}

function pickProblem(record: ResearchRecord, pick: WindowPick): EngineError | undefined {
  if (!record.beats.some((b) => b.id === pick.beat))
    return engineError('BROLL_BEAT_UNKNOWN', `Beat "${pick.beat}" is not in ${record.id}.`);
  if (pick.outSec - pick.inSec < 0.3)
    return engineError(
      'BROLL_BAD_WINDOW',
      `Window ${String(pick.inSec)}–${String(pick.outSec)} s is too short.`,
      'Give at least 0.3 s, outSec after inSec.',
    );
  return undefined;
}

function resolvePick(
  record: ResearchRecord,
  pick: WindowPick,
): Result<{ candidate: Candidate; footage: Footage }, EngineError> {
  const candidate = record.candidates.find((c) => c.id === pick.candidate);
  if (candidate === undefined)
    return err(
      engineError(
        'BROLL_CANDIDATE_UNKNOWN',
        `There is no candidate "${pick.candidate}" in ${record.id}.`,
        'Log it with log_broll_candidate first.',
      ),
    );
  const bad = pickProblem(record, pick);
  if (bad !== undefined) return err(bad);
  const footage = footageFor(record, candidate, pick);
  return footage === undefined ? err(noFootage(candidate)) : ok({ candidate, footage });
}

interface Sampled {
  readonly samples: QcSamples;
  readonly times: readonly number[];
  readonly shape: MediaShape;
}

async function sample(
  deps: QcDeps,
  at: { footage: Footage; pick: WindowPick; signal?: AbortSignal | undefined },
): Promise<Result<Sampled, EngineError>> {
  const { footage, pick } = at;
  const shape = await deps.kit.pixels.probe(footage.path, at.signal);
  if (!shape.ok) return shape;
  const times = sampleTimesMs(pick.inSec - footage.offsetSec, pick.outSec - footage.offsetSec);
  const read = { path: footage.path, atMs: times, width: QC_WIDTH, signal: at.signal };
  const frames = await deps.kit.pixels.read(read);
  if (!frames.ok) return frames;
  const [first, afterFirst, mid, beforeLast, last] = frames.value;
  if (!first || !afterFirst || !mid || !beforeLast || !last)
    return err(
      engineError(
        'INPUT_CORRUPT',
        `Could not read frames ${String(pick.inSec)}–${String(pick.outSec)} s of ${footage.path}.`,
        'Pick a window inside the video.',
      ),
    );
  return ok({ samples: { first, afterFirst, mid, beforeLast, last }, times, shape: shape.value });
}

async function checkOne(
  deps: QcDeps,
  at: {
    record: ResearchRecord;
    pick: WindowPick;
    id: string;
    downloadHeight: number;
    signal?: AbortSignal | undefined;
  },
): Promise<Result<CheckedWindow, EngineError>> {
  const { record, pick } = at;
  const found = resolvePick(record, pick);
  if (!found.ok) return found;
  const { candidate, footage } = found.value;
  const got = await sample(deps, { footage, pick, signal: at.signal });
  if (!got.ok) return got;
  const { samples, times, shape } = got.value;
  const findings = pixelQc(samples, pick.region ?? FULL_REGION);
  const window = judgeWindow({
    ...pick,
    id: at.id,
    candidate,
    cx: pick.cx ?? (findings.region.x0 + findings.region.x1) / 2,
    source: footage.proxy ? sourceSizeAt(shape, at.downloadHeight) : shape,
    findings,
    others: record.windows,
    otherCandidates: record.candidates,
  });
  const stillTimes = [times[0], times[2], times[4]].filter((t): t is number => t !== undefined);
  const stills = await deps.grabber.grab({ path: footage.path, atMs: stillTimes, maxSize: 480 });
  return ok({ window, stills: stills.ok ? stills.value : [] });
}

function idFor(record: ResearchRecord, pick: WindowPick, taken: number): string {
  const same = record.windows.find(
    (w) =>
      w.candidate === pick.candidate &&
      w.beat === pick.beat &&
      w.inSec === pick.inSec &&
      w.outSec === pick.outSec,
  );
  return same?.id ?? `w${String(taken + 1)}`;
}

/** QC for each picked window on its proxy or file; re-checking a window replaces its result. */
export async function checkWindows(
  deps: QcDeps,
  req: {
    readonly researchId: string;
    readonly windows: readonly WindowPick[];
    readonly downloadHeight: number;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<Result<{ record: ResearchRecord; checked: CheckedWindow[] }, EngineError>> {
  const loaded = await deps.kit.store.load(req.researchId);
  if (!loaded.ok) return loaded;
  let record = loaded.value;
  const checked: CheckedWindow[] = [];
  for (const pick of req.windows) {
    const id = idFor(record, pick, record.windows.length);
    const one = await checkOne(deps, {
      record,
      pick,
      id,
      downloadHeight: req.downloadHeight,
      signal: req.signal,
    });
    if (!one.ok) return one;
    checked.push(one.value);
    record = {
      ...record,
      windows: [...record.windows.filter((w) => w.id !== id), one.value.window],
    };
  }
  const saved = await deps.kit.store.save(record);
  return saved.ok ? ok({ record, checked }) : saved;
}

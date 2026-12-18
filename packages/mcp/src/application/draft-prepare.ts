import {
  brollSources,
  buildTimeline,
  ok,
  type Analysis,
  type Canvas,
  type EditPlan,
  type EngineError,
  type Result,
} from '@reelsmith/schema';
import { audioKeyText, draftName, videoKeyText, type DraftFiles } from '../domain/draft-key.js';
import { draftFrames } from '../domain/draft-window.js';
import { activeLook, checkLook, type RenderLook } from '../domain/render-look.js';
import {
  applyRenderOptions,
  type RenderOptions,
  type VoiceRequest,
} from '../domain/render-options.js';
import type { DraftInputs } from '../ports/draft-inputs.port.js';
import type { DraftScale, DraftStride } from '../ports/draft-renderer.port.js';
import type { FileInspector, Hasher, WorkStore } from '../ports/work-store.port.js';
import { loadPlanAndAnalysis } from './render-reel.js';

export interface DraftRequest {
  readonly planId: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly canvas?: Canvas;
  readonly scale: DraftScale;
  readonly stride: DraftStride;
  readonly options: RenderOptions;
  readonly look: RenderLook;
  /** Also answer with the reel's audio master (built in parallel with the window). */
  readonly audio: boolean;
}

/** One draft call, worked out: the plan as render draws it, and the two file names. */
export interface Prepared {
  readonly plan: EditPlan;
  readonly analysis: Analysis;
  readonly canvas: Canvas;
  readonly look: RenderLook;
  readonly voice?: VoiceRequest;
  readonly video: string;
  readonly audio: string;
}

export interface PrepareDeps {
  readonly work: WorkStore;
  readonly files: FileInspector;
  readonly hasher: Hasher;
  readonly inputs: DraftInputs;
}

const DEFAULT_RATE = { num: 30, den: 1 };

/** The window checked against the reel's length before any running draft is touched. */
function checkWindow(req: DraftRequest, plan: EditPlan, analysis: Analysis) {
  const rate = analysis.media.frameRate ?? DEFAULT_RATE;
  const durationMs = buildTimeline(plan, analysis).durationMs;
  const frameCount = Math.round((durationMs * rate.num) / (1000 * rate.den));
  return draftFrames({ ...req, frameCount, rate });
}

/** Each B-roll file as `<path> <size>:<mtime>`: a replaced picture or clip is a new draft. */
async function brollStamps(files: FileInspector, plan: EditPlan): Promise<string[]> {
  const paths = (plan.broll ?? []).flatMap((item) => brollSources(item).map((s) => s.path));
  return Promise.all(
    paths.map(async (path) => {
      const facts = await files.inspect(path);
      return facts.ok
        ? `${path} ${String(facts.value.sizeBytes)}:${String(facts.value.mtimeMs)}`
        : `${path} missing`;
    }),
  );
}

function soundsOf(deps: PrepareDeps, plan: EditPlan): Promise<string> {
  const music = plan.audio.music;
  return deps.inputs.soundsStamp(music === undefined ? {} : { musicTrackId: music.trackId });
}

async function draftFiles(
  deps: PrepareDeps,
  plan: EditPlan,
  analysis: Analysis,
): Promise<DraftFiles> {
  const music = plan.audio.music;
  const [style, shots, broll, beats] = await Promise.all([
    deps.inputs.styleStamp(plan.style.id),
    deps.inputs.shotsStamp(analysis.id),
    brollStamps(deps.files, plan),
    music === undefined ? undefined : deps.inputs.beatsStamp(music.trackId),
  ]);
  return { style, shots, broll, ...(beats === undefined ? {} : { beats }) };
}

/** Everything the audio master depends on, as its key text. */
async function audioKeyOf(
  deps: PrepareDeps,
  k: { plan: EditPlan; analysis: Analysis; files: DraftFiles; voice: VoiceRequest | undefined },
): Promise<string> {
  const { plan, analysis } = k;
  return audioKeyText({
    segments: buildTimeline(plan, analysis).segments,
    audio: plan.audio,
    broll: plan.broll,
    styleId: plan.style.id,
    // The style folder (it picks the B-roll entry sounds), stamped once with the video key's.
    styleFiles: k.files.style,
    brollFiles: k.files.broll,
    sounds: await soundsOf(deps, plan),
    voice: k.voice,
    engine: deps.inputs.engine,
    clipSha: analysis.media.sha256,
  });
}

/** checkLook, the plan and analysis, the render options, the window and both cache names. */
export async function prepareDraft(
  deps: PrepareDeps,
  req: DraftRequest,
): Promise<Result<Prepared, EngineError>> {
  const look = checkLook(req.look);
  if (!look.ok) return look;
  const loaded = await loadPlanAndAnalysis(deps, req.planId);
  if (!loaded.ok) return loaded;
  const { plan } = loaded.value;
  const { analysis } = loaded.value.stored;
  const window = checkWindow(req, plan, analysis);
  if (!window.ok) return window;
  const applied = applyRenderOptions({ plan, analysis, options: req.options });
  const canvas = req.canvas ?? plan.canvases[0] ?? '9:16';
  const active = activeLook(look.value);
  const files = await draftFiles(deps, plan, analysis);
  const common = { engine: deps.inputs.engine, clipSha: analysis.media.sha256 };
  const videoKey = videoKeyText({ ...req, plan, canvas, look: active, files, ...common });
  const audioKey = await audioKeyOf(deps, { plan, analysis, files, voice: applied.voice });
  return ok({
    plan: applied.plan,
    analysis,
    canvas,
    look: active,
    ...(applied.voice === undefined ? {} : { voice: applied.voice }),
    video: draftName.video(deps.hasher.sha256Hex(videoKey)),
    audio: draftName.audio(deps.hasher.sha256Hex(audioKey)),
  });
}

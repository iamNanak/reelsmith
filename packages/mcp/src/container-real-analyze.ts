/**
 * Composition root, analyze part: whisper and ffmpeg from createNodeAnalyzeDeps, plus the ONNX
 * adapters from P2-1. Person masks: Apple Vision on macOS (unchanged; ONNX only when the Vision
 * helper is not installed), ONNX everywhere else.
 * Face track: ONNX on every OS. Missing ONNX models never stop an analysis: the clip gets
 * `faces: 'unavailable'` (or no person mask) and the analyze tool shows the install_assets call.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createAnalyzer,
  createNodeAnalyzeDeps,
  createNodeOnnxAdapters,
  defaultModelDirs,
  type AnalyzeDeps,
  FACE_TRACK_FILE,
  personMaskPath,
  MODEL_CATALOG,
} from '@reelsmith/analyze';
import type { Analysis } from '@reelsmith/schema';
import { createRealClipAnalyzer } from './adapters/real/real-clip-analyzer.adapter.js';
import type { ClipAnalyzer } from './ports/clip-analyzer.port.js';
import type { Logger } from './ports/logger.port.js';

export interface RealAnalyzeOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDir: string;
  readonly logger: Logger;
  readonly platform?: NodeJS.Platform;
}

export async function createRealAnalyzer(options: RealAnalyzeOptions): Promise<ClipAnalyzer> {
  const modelDirs = defaultModelDirs({ ...options.env }, options.homeDir);
  const base = await createNodeAnalyzeDeps({ modelDirs });
  const onnx = await createNodeOnnxAdapters({ modelDirs });
  const mac = (options.platform ?? process.platform) === 'darwin';
  const masker = mac ? withFallback(base.masker, onnx.masker) : onnx.masker;
  const deps = { ...base, masker, faces: onnx.faces };
  return createRealClipAnalyzer({
    engine: createAnalyzer(deps),
    logger: options.logger,
    models: { models: MODEL_CATALOG },
  });
}

type Masker = AnalyzeDeps['masker'];

/** The primary masker, or the fallback when the primary's helper is not installed. */
export function withFallback(primary: Masker, fallback: Masker): Masker {
  return {
    mask: async (req) => {
      const result = await primary.mask(req);
      return !result.ok && result.error.code === 'TOOL_MISSING' ? fallback.mask(req) : result;
    },
  };
}

/** analyze's person-mask.mkv for this analysis, when it has one. */
export function maskPathIn(analysis: Analysis, workDir: string): string | undefined {
  return personMaskPath(analysis, workDir);
}

/** analyze writes face-track.json next to person-mask.mkv; only 'ready' means it is there. */
export function faceTrackPathIn(analysis: Analysis, workDir: string): string | undefined {
  return analysis.faces === 'ready' ? join(workDir, analysis.id, FACE_TRACK_FILE) : undefined;
}

/** analyze's shot list (`find_clips` writes it), when there is one next to the analysis. */
const SHOTS_FILE = 'shots.json';

/**
 * Source ms where each shot after the first starts, from `<workDir>/<id>/shots.json`; none when
 * the clip has no shot list yet or it cannot be read. Captions use them as page breaks.
 */
export async function shotChangesIn(
  analysis: Analysis,
  workDir: string,
): Promise<{ shotChangesMs?: number[] }> {
  try {
    const text = await readFile(join(workDir, analysis.id, SHOTS_FILE), 'utf8');
    const shots = (JSON.parse(text) as { shots?: unknown }).shots;
    if (!Array.isArray(shots)) return {};
    const starts = shots.map((shot: unknown) => (shot as { startMs?: unknown }).startMs);
    const changes = starts.filter((ms): ms is number => typeof ms === 'number' && ms > 0);
    return changes.length === 0 ? {} : { shotChangesMs: changes };
  } catch {
    return {};
  }
}

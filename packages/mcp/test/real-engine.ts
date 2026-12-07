/**
 * Shared set-up for tests that run the real engine (ffmpeg, whisper-cli, models, the Vision
 * helper). Every such test skips itself with `realEngineMissing()` on a machine without them.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseEditPlan, type Analysis, type EditPlan } from '@reelsmith/schema';
import { createRealEngine, type EngineAdapters } from '../src/container-real.js';
import type { Logger } from '../src/ports/logger.port.js';

const run = promisify(execFile);

export const REPO = fileURLToPath(new URL('../../../', import.meta.url));
/** render's static test style; Billboard v0 does not exist yet. */
export const FIXTURE_STYLES_DIR = join(REPO, 'packages/render/test/fixtures/static-style');
export const FIXTURE_STYLE_ID = 'billboard-fixture';

const BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];

function binary(name: string): string | undefined {
  const dirs = [...(process.env['PATH'] ?? '').split(delimiter), ...BIN_DIRS].filter(Boolean);
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  return dirs.map((dir) => join(dir, file)).find((path) => existsSync(path));
}

/** REELSMITH_MODELS_DIR, else the repo's (git-ignored) models/ folder. */
export function modelsDir(): string {
  const fromEnv = process.env['REELSMITH_MODELS_DIR'];
  return fromEnv !== undefined && fromEnv !== '' ? fromEnv : join(REPO, 'models');
}

function hasModels(dir: string): boolean {
  const files = existsSync(dir) ? readdirSync(dir) : [];
  return files.some((f) => /^ggml-(base|small)/.test(f)) && files.some((f) => /silero/.test(f));
}

/** Why the real engine cannot run here, or undefined when it can. */
export function realEngineMissing(): string | undefined {
  if (process.platform !== 'darwin') return 'needs macOS (VideoToolbox, Apple Vision)';
  const tools = ['ffmpeg', 'ffprobe', 'whisper-cli', 'whisper-vad-speech-segments', 'say'];
  const missing = tools.filter((tool) => binary(tool) === undefined);
  if (missing.length > 0) return `missing ${missing.join(', ')}`;
  return hasModels(modelsDir()) ? undefined : `no whisper models in ${modelsDir()}`;
}

export function ffmpegPath(): string {
  return binary('ffmpeg') ?? 'ffmpeg';
}

/** Environment for a real server or engine: the fixture style and the test models. */
export function realEnv(over: Record<string, string> = {}): Record<string, string> {
  return {
    ...(process.env as Record<string, string>),
    REELSMITH_STYLES_DIR: FIXTURE_STYLES_DIR,
    REELSMITH_MODELS_DIR: modelsDir(),
    ...over,
  };
}

export const SPEECH =
  'Reelsmith turns a raw phone clip into a finished vertical reel. Nobody edits by hand anymore.';

/**
 * A short clip with real speech (macOS `say`) over a moving test picture: fast to analyse.
 * `repeat` says the text that many times (about 6 s each) for a longer clip.
 */
export async function makeSpeechClip(
  dir: string,
  clip: { name?: string; repeat?: number } = {},
): Promise<string> {
  const name = clip.name ?? 'speech.mp4';
  const speech = join(dir, `${name}.aiff`);
  const out = join(dir, name);
  await run('say', [
    '-o',
    speech,
    Array(clip.repeat ?? 1)
      .fill(SPEECH)
      .join(' '),
  ]);
  const ffmpeg = ffmpegPath();
  await run(ffmpeg, [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30'],
    ...['-i', speech, '-shortest', '-pix_fmt', 'yuv420p', '-c:v', 'mpeg4', '-q:v', '4'],
    ...['-c:a', 'aac', '-b:a', '128k', out],
  ]);
  return out;
}

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** The real engine adapters, on the fixture style and the test models. */
export async function realTestEngine(req: {
  workDir: string;
  logger?: Logger;
}): Promise<EngineAdapters> {
  const engine = await createRealEngine({
    env: realEnv(),
    homeDir: req.workDir,
    workDir: req.workDir,
    logger: req.logger ?? silentLogger,
  });
  if (!engine.ok) throw new Error(`${engine.error.code}: ${engine.error.message}`);
  return engine.value;
}

/** The longest word in the transcript (the first one on ties): the featured word. */
export function longestWord(analysis: Analysis, keep: (i: number) => boolean = () => true): number {
  let best = -1;
  for (const [i, word] of analysis.transcript.words.entries()) {
    const longer =
      best === -1 || word.text.length > (analysis.transcript.words[best]?.text.length ?? 0);
    if (keep(i) && longer) best = i;
  }
  if (best === -1) throw new Error('the transcript has no words');
  return best;
}

/** No cuts, captions on, the longest word featured in the fixture style. */
export function fixturePlan(analysis: Analysis, styleId = FIXTURE_STYLE_ID): EditPlan {
  const word = longestWord(analysis);
  const parsed = parseEditPlan({
    version: 1,
    source: { kind: 'clip', path: analysis.media.path, analysisId: analysis.id },
    canvases: ['9:16'],
    cuts: [],
    captions: { enabled: true, emphasis: [], overrides: [] },
    style: {
      id: styleId,
      slots: { featured: [{ id: 'f-1', anchor: { startWord: word, endWord: word } }] },
    },
    audio: {},
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
  return parsed.value;
}

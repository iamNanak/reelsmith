// Compares the ONNX person masker with Apple Vision on the same clips (macOS only).
// Usage: pnpm --filter @reelsmith/analyze parity [clip id or path ...] [--seconds 30]
// With no clips it uses every clip in tests/golden/clips. Needs ffmpeg, the built
// reelsmith-vision helper and the ONNX model (pnpm --filter @reelsmith/analyze models:fetch).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import {
  createNodeProcessRunner,
  createNodeWorkFs,
  type RunningProcess,
} from '@reelsmith/platform';
import type { Analysis } from '@reelsmith/schema';
import { createAppleVisionMasker } from '../src/adapters/apple-vision-masker.adapter.js';
import { createFfprobeMediaProbe } from '../src/adapters/ffmpeg.adapter.js';
import { createFsModelStore } from '../src/adapters/fs-model-store.adapter.js';
import { createOnnxMasker } from '../src/adapters/onnx-masker.adapter.js';
import { createOnnxModelLoader } from '../src/adapters/onnx-runtime.adapter.js';
import { findVisionHelper } from '../src/adapters/vision-helper.js';
import { createFrameChunker } from '../src/domain/frame-chunker.js';
import { MASK_FILE } from '../src/domain/mask-commands.js';
import { maskGeometry } from '../src/domain/mask-geometry.js';
import { buildMediaInfo } from '../src/domain/media-info.js';
import {
  createParityAccumulator,
  type ParityReport,
  type Summary,
} from '../src/domain/mask-parity.js';
import type { Masker } from '../src/ports/support.port.js';
import { findRepoRoot } from './repo-root.js';

const REPO = findRepoRoot();
const CLIPS = join(REPO, 'tests/golden/clips');
const SOURCE = { width: 90, height: 160 };
const runner = createNodeProcessRunner();
const fs = createNodeWorkFs();

interface Row {
  readonly clip: string;
  readonly seconds: number;
  readonly visionSeconds: number;
  readonly onnxSeconds: number;
  readonly report: ParityReport;
}

async function main(): Promise<void> {
  const { clips, seconds } = parseArgs(process.argv.slice(2));
  const helper = await findVisionHelper({ repoRoot: REPO });
  if (process.platform !== 'darwin' || !existsSync(helper)) {
    throw new Error(
      'Parity needs macOS and the built helper (native/vision/scripts/build-release.sh).',
    );
  }
  const vision = createAppleVisionMasker({
    runner,
    ffmpeg: 'ffmpeg',
    ffprobe: 'ffprobe',
    helper,
    fs,
  });
  const models = createFsModelStore({
    dirs: [process.env.REELSMITH_MODELS_DIR ?? join(REPO, 'models')],
  });
  const onnx = createOnnxMasker({
    runner,
    ffmpeg: 'ffmpeg',
    ffprobe: 'ffprobe',
    models,
    loader: createOnnxModelLoader(),
    fs,
  });
  const rows: Row[] = [];
  for (const clip of clips) {
    process.stderr.write(`parity: ${clip}\n`);
    rows.push(await compareClip({ clip, seconds, vision, onnx }));
  }
  process.stdout.write(`${formatTable(rows)}\n`);
}

function parseArgs(args: readonly string[]): { clips: string[]; seconds: number } {
  const at = args.indexOf('--seconds');
  const seconds = at === -1 ? 30 : Number(args[at + 1]);
  const named = args.filter((arg, i) => arg !== '--seconds' && (at === -1 || i !== at + 1));
  const clips = named.length > 0 ? named.map(clipPath) : goldenClips();
  return { clips, seconds };
}

function clipPath(idOrPath: string): string {
  if (existsSync(idOrPath)) return resolve(idOrPath);
  const file = readdirSync(join(CLIPS, idOrPath)).find((name) => name.startsWith('clip.'));
  if (file === undefined) throw new Error(`No clip for ${idOrPath}`);
  return join(CLIPS, idOrPath, file);
}

function goldenClips(): string[] {
  return readdirSync(CLIPS)
    .filter((id) => !id.startsWith('.'))
    .flatMap((id) =>
      readdirSync(join(CLIPS, id))
        .filter((f) => f.startsWith('clip.'))
        .map((f) => join(CLIPS, id, f)),
    );
}

interface CompareInput {
  readonly clip: string;
  readonly seconds: number;
  readonly vision: Masker;
  readonly onnx: Masker;
}

async function compareClip({ clip, seconds, vision, onnx }: CompareInput): Promise<Row> {
  const dir = mkdtempSync(join(tmpdir(), 'rs-parity-'));
  try {
    const trimmed = join(dir, `clip${extname(clip)}`);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      clip,
      '-t',
      String(seconds),
      '-c',
      'copy',
      trimmed,
    ]);
    const media = await probe(trimmed);
    const visionSeconds = await timedMask(vision, {
      input: trimmed,
      outDir: join(dir, 'vision'),
      media,
    });
    const onnxSeconds = await timedMask(onnx, { input: trimmed, outDir: join(dir, 'onnx'), media });
    const report = await measure({ dir, input: trimmed, media });
    const id = clip.split('/').at(-2) ?? clip;
    return { clip: id, seconds: media.durationMs / 1000, visionSeconds, onnxSeconds, report };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function probe(path: string): Promise<Analysis['media']> {
  const facts = await createFfprobeMediaProbe({ runner, ffprobe: 'ffprobe' }).probe({ path });
  if (!facts.ok) throw new Error(facts.error.message);
  const info = buildMediaInfo({ path, facts: facts.value, file: { sizeBytes: 1, sha256: 'a' } });
  if (!info.ok) throw new Error(info.error.message);
  return info.value;
}

async function timedMask(masker: Masker, req: Parameters<Masker['mask']>[0]): Promise<number> {
  const started = performance.now();
  const result = await masker.mask(req);
  if (!result.ok || result.value !== 'ready')
    throw new Error(`Masking failed: ${JSON.stringify(result)}`);
  return (performance.now() - started) / 1000;
}

function decodeGray(input: string, filters: readonly string[]): RunningProcess {
  const args = [
    '-v',
    'error',
    '-nostdin',
    '-i',
    input,
    '-map',
    '0:v:0',
    ...filters,
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
    '-',
  ];
  return runner.spawn({ file: 'ffmpeg', args });
}

async function* framesOf(proc: RunningProcess, frameBytes: number): AsyncGenerator<Uint8Array> {
  const chunker = createFrameChunker(frameBytes);
  for await (const chunk of proc.stdout) {
    yield* chunker.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
  }
}

async function measure(job: {
  dir: string;
  input: string;
  media: Analysis['media'];
}): Promise<ParityReport> {
  const size = maskGeometry(job.media);
  const rate = job.media.frameRate ?? { num: 30, den: 1 };
  const grid = `fps=${String(rate.num)}/${String(rate.den)}`;
  const maskBytes = size.width * size.height;
  const reference = framesOf(decodeGray(join(job.dir, 'vision', MASK_FILE), []), maskBytes);
  const candidate = framesOf(decodeGray(join(job.dir, 'onnx', MASK_FILE), []), maskBytes);
  const scale = `${grid},scale=${String(SOURCE.width)}:${String(SOURCE.height)}`;
  const source = framesOf(decodeGray(job.input, ['-vf', scale]), SOURCE.width * SOURCE.height);
  const parity = createParityAccumulator();
  for (;;) {
    const [a, b, c] = await Promise.all([reference.next(), candidate.next(), source.next()]);
    if (a.done === true || b.done === true || c.done === true) break;
    parity.add({ reference: a.value, candidate: b.value, source: c.value });
  }
  await Promise.all([
    reference.return(undefined),
    candidate.return(undefined),
    source.return(undefined),
  ]);
  return parity.report();
}

const num = (value: number, digits = 3) => (Number.isNaN(value) ? '–' : value.toFixed(digits));
const pair = (s: Summary) => `${num(s.mean)} / ${num(s.p5)} (${String(s.count)})`;

function formatTable(rows: readonly Row[]): string {
  const head = [
    '| Clip | s | IoU ONNX vs Vision, mean / p5 / min | Still IoU Vision, mean / p5 (pairs) | Still IoU ONNX | Flicker Vision / ONNX (mean abs Δ, 0–255) | Time Vision / ONNX (s) |',
    '| --- | --: | --- | --- | --- | --- | --- |',
  ];
  const body = rows.map(({ clip, seconds, visionSeconds, onnxSeconds, report: r }) =>
    [
      clip,
      seconds.toFixed(1),
      `${num(r.agreement.mean)} / ${num(r.agreement.p5)} / ${num(r.agreement.min)}`,
      pair(r.referenceStill),
      pair(r.candidateStill),
      `${num(r.referenceFlicker, 2)} / ${num(r.candidateFlicker, 2)}`,
      `${visionSeconds.toFixed(1)} / ${onnxSeconds.toFixed(1)}`,
    ].join(' | '),
  );
  return [...head, ...body.map((line) => `| ${line} |`)].join('\n');
}

await main();

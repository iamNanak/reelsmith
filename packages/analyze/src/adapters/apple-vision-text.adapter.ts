import type { ProcessRunner } from '@reelsmith/platform';
import { parseTextLines } from '../domain/frame-text.js';
import type { FrameText, TextFinder, TextFindRequest } from '../ports/support.port.js';

export interface AppleVisionTextDeps {
  readonly runner: ProcessRunner;
  readonly ffmpeg: string;
  /** Path of `reelsmith-vision` (see findVisionHelper). */
  readonly helper: string;
  /** Defaults to process.platform; anything but 'darwin' finds nothing to look with. */
  readonly platform?: string;
}

/** A finder that never looks: off macOS, or without the helper. */
export function createNoopTextFinder(): TextFinder {
  return { find: () => Promise.resolve(undefined) };
}

/** Burned-in text with Apple Vision: ffmpeg decodes each moment at full size → the helper. */
export function createAppleVisionTextFinder(deps: AppleVisionTextDeps): TextFinder {
  if ((deps.platform ?? process.platform) !== 'darwin') return createNoopTextFinder();
  return { find: (req) => findText(deps, req) };
}

async function frameAt(deps: AppleVisionTextDeps, req: TextFindRequest, atMs: number) {
  const { width, height } = req.size;
  const args = [
    ...['-nostdin', '-hide_banner', '-v', 'error', '-ss', (atMs / 1000).toFixed(3)],
    ...['-i', req.input, '-frames:v', '1', '-vf', `scale=${String(width)}:${String(height)}`],
    ...['-f', 'rawvideo', '-pix_fmt', 'bgra', '-'],
  ];
  const run = await deps.runner.run({ file: deps.ffmpeg, args }, signalOf(req));
  const bytes = width * height * 4;
  return run.ok && run.value.stdout.length === bytes ? run.value.stdout : undefined;
}

const signalOf = (req: TextFindRequest) => (req.signal ? { signal: req.signal } : {});

async function findText(
  deps: AppleVisionTextDeps,
  req: TextFindRequest,
): Promise<(readonly FrameText[])[] | undefined> {
  const frames: Uint8Array[] = [];
  for (const atMs of req.atMs) {
    const frame = await frameAt(deps, req, atMs);
    if (frame === undefined) return undefined;
    frames.push(frame);
  }
  const size = `${String(req.size.width)}x${String(req.size.height)}`;
  const child = deps.runner.spawn(
    { file: deps.helper, args: ['text', '--in-size', size] },
    { stdin: 'pipe', ...signalOf(req) },
  );
  const chunks: Buffer[] = [];
  child.stdout.on('data', (c: Buffer) => chunks.push(c));
  for (const frame of frames) child.stdin?.write(frame);
  child.stdin?.end();
  const done = await child.done();
  if (!done.ok) return undefined;
  return parseTextLines(Buffer.concat(chunks).toString('utf8'), frames.length);
}

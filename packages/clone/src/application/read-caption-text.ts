import type { CaptionText, ReelMeasurement } from '../domain/build-profile.js';
import { classifyCase, wordsPerLine } from '../domain/text-case.js';
import type { CaptionTextReader } from '../ports/caption-text.port.js';

export interface CaptionTextContext {
  readonly reader: CaptionTextReader;
  readonly framesPerReel: number;
  readonly signal?: AbortSignal;
}

/** Evenly spaced frame times inside the reel, never on its first or last frame. */
function ocrTimes(durationMs: number, count: number): number[] {
  const step = durationMs / (count + 1);
  return Array.from({ length: count }, (_, index) => Math.round(step * (index + 1)));
}

/** Caption case and words per line from the OCR reader, or undefined when it is unavailable. */
export async function readCaptionText(
  ctx: CaptionTextContext,
  reels: readonly ReelMeasurement[],
): Promise<CaptionText | undefined> {
  const lines: string[] = [];
  for (const reel of reels) {
    const atMs = ocrTimes(reel.durationMs, ctx.framesPerReel);
    const request = { path: reel.path, atMs };
    const reading = await ctx.reader.read(
      ctx.signal === undefined ? request : { ...request, signal: ctx.signal },
    );
    if (reading.kind === 'unavailable') return undefined;
    lines.push(...reading.lines.map((line) => line.text));
  }
  const textCase = classifyCase(lines);
  const perLine = wordsPerLine(lines);
  return {
    ...(textCase === undefined ? {} : { case: textCase }),
    ...(perLine === undefined ? {} : { wordsPerLine: perLine }),
  };
}

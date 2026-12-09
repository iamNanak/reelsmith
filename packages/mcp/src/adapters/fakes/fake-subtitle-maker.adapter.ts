import { ok } from '@reelsmith/schema';
import type {
  SubtitleFile,
  SubtitleMaker,
  SubtitleRequest,
} from '../../ports/subtitle-maker.port.js';

/** Text the fake returns for a format: a one-cue file, the same every time. */
function placeholder(format: SubtitleFile['format']): string {
  return format === 'vtt'
    ? 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nfake subtitle\n'
    : '1\n00:00:00,000 --> 00:00:01,000\nfake subtitle\n';
}

/**
 * Fake mode's subtitle maker: one placeholder file per requested format, no render import.
 * Tests pass `decide` to return their own outcome (a file list or an error).
 */
export function createFakeSubtitleMaker(
  decide: (req: SubtitleRequest) => ReturnType<SubtitleMaker['make']> = (req) =>
    ok(req.formats.map((format) => ({ format, text: placeholder(format) }))),
): SubtitleMaker & { readonly calls: SubtitleRequest[] } {
  const calls: SubtitleRequest[] = [];
  return {
    calls,
    make: (req) => {
      calls.push(req);
      return decide(req);
    },
  };
}

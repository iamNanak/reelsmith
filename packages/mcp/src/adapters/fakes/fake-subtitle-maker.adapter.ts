import { engineError, err, ok } from '@reelsmith/schema';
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

/** One placeholder per format, then (with `translation`) one per format in the plan language. */
function placeholders(req: SubtitleRequest): ReturnType<SubtitleMaker['make']> {
  const spoken = req.formats.map((format) => ({ format, text: placeholder(format) }));
  if (req.translation !== true) return ok({ files: spoken, warnings: [] });
  const lang = req.plan.captions.translation?.lang;
  if (lang === undefined) {
    return err(engineError('SUBTITLES_NO_TRANSLATION', 'The plan has no captions.translation.'));
  }
  const translated = req.formats.map((format) => ({ format, text: placeholder(format), lang }));
  return ok({ files: [...spoken, ...translated], warnings: [] });
}

/**
 * Fake mode's subtitle maker: placeholder files per requested format, no render import.
 * Tests pass `decide` to return their own outcome (a file set or an error).
 */
export function createFakeSubtitleMaker(
  decide: (req: SubtitleRequest) => ReturnType<SubtitleMaker['make']> = placeholders,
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

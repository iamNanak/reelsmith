import { formatSrt, formatVtt, subtitlesFor, type SubtitleCue } from '@reelsmith/render';
import { ok } from '@reelsmith/schema';
import type { SubtitleFormat, SubtitleMaker } from '../../ports/subtitle-maker.port.js';

const FORMATTERS: Record<SubtitleFormat, (cues: readonly SubtitleCue[]) => string> = {
  srt: formatSrt,
  vtt: formatVtt,
};

/** SubtitleMaker on render's `subtitlesFor` and the SRT/VTT formatters. */
export function createRenderSubtitleMaker(): SubtitleMaker {
  return {
    make: ({ formats, ...req }) => {
      const cues = subtitlesFor(req);
      if (!cues.ok) return cues;
      return ok(formats.map((format) => ({ format, text: FORMATTERS[format](cues.value) })));
    },
  };
}

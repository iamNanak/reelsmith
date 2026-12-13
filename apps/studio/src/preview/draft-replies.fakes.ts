// render_draft replies as the real engine answers them (tests/contracts/render-draft-replies.json):
// a 29.97 fps reel drafted at stride 2, so `fps` is 14.985 and `firstFrame` counts 29.97 fps
// frames. Fakes that answered stride 1 at "30 fps" hid QA C1 (firstFrame / fps happened to work).
import type { DraftAsk, DraftReply } from '../api.js';

export const REEL_RATE = { num: 30000, den: 1001 };
const STRIDE = 2;

/** The first reel frame that starts at or after `ms` (the engine's rule, with its float snap). */
function frameAtOrAfter(ms: number): number {
  const position = (ms * REEL_RATE.num) / (1000 * REEL_RATE.den);
  const nearest = Math.round(position);
  return Math.abs(position - nearest) < 1e-6 ? nearest : Math.ceil(position);
}

/** The video fields of the engine's reply to `ask` (stride 2 on the 29.97 fps grid). */
export function realWindow(ask: Pick<DraftAsk, 'startMs' | 'endMs'>) {
  const first = Math.ceil(frameAtOrAfter(ask.startMs) / STRIDE) * STRIDE;
  const end = frameAtOrAfter(ask.endMs);
  const frameCount = Math.max(0, Math.ceil((end - first) / STRIDE));
  return {
    firstFrame: first,
    frameCount,
    fps: REEL_RATE.num / (REEL_RATE.den * STRIDE),
    startMs: (first * 1000 * REEL_RATE.den) / REEL_RATE.num,
    endMs: ask.endMs,
  };
}

/** A whole successful reply, files named after the plan and window. */
export function realReply(a: DraftAsk, patch: Partial<DraftReply> = {}): DraftReply {
  return {
    ok: true,
    videoPath: `/w/${a.planId}-${String(a.startMs)}.mp4`,
    audioPath: `/w/${a.planId}-audio.m4a`,
    audioMime: 'audio/mp4; codecs="mp4a.40.2"',
    audioPrimingSec: 0.02,
    ...realWindow(a),
    mime: 'video/mp4; codecs="avc1.42E01E"',
    cached: false,
    ...patch,
  };
}

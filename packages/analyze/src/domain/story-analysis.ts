import {
  AnalysisSchema,
  ANALYSIS_VERSION,
  frameRateToFps,
  type Analysis,
  type FrameRate,
} from '@reelsmith/schema';
import type { PacedScript } from './script-pace.js';

/** What the story backdrop clip is: encode made it, so nothing needs probing. */
export interface StoryBackdropFacts {
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  readonly frameRate: FrameRate;
}

/**
 * The media block for a generated backdrop: constant frame rate, SDR, upright, and always
 * an audio track (silence, or the user's voiceover), like analyze writes for a real clip.
 */
export function storyMediaInfo(facts: StoryBackdropFacts): Analysis['media'] {
  return {
    path: facts.path,
    sha256: facts.sha256,
    sizeBytes: facts.sizeBytes,
    durationMs: facts.durationMs,
    width: facts.width,
    height: facts.height,
    rotation: 0,
    fps: Math.round(frameRateToFps(facts.frameRate) * 1000) / 1000,
    frameRate: facts.frameRate,
    isVfr: false,
    hasAudio: true,
    colour: { transfer: 'sdr' },
  };
}

export interface StoryAnalysisInput {
  /** Safe folder name, e.g. "story-1a2b3c4d5e6f7a8b". */
  readonly id: string;
  /** ISO time. */
  readonly createdAt: string;
  readonly media: Analysis['media'];
  readonly paced: PacedScript;
}

/**
 * An ordinary Analysis for a paced story, so plan_edit, render and revise treat it like any
 * clip. Nobody speaks and nobody is in the picture: no voice segments (music is not ducked),
 * no suggested cuts (dead-air and filler cuts must not fire on paced text), no fillers,
 * no person mask and no face track. A schema failure here is a bug, so it throws.
 */
export function buildStoryAnalysis(input: StoryAnalysisInput): Analysis {
  const { paced, media } = input;
  const lastEndMs = paced.words.at(-1)?.range.endMs ?? 0;
  if (lastEndMs > media.durationMs) {
    throw new Error(
      `story backdrop is ${String(media.durationMs)} ms but the words run to ${String(lastEndMs)} ms`,
    );
  }
  return AnalysisSchema.parse({
    version: ANALYSIS_VERSION,
    id: input.id,
    createdAt: input.createdAt,
    media,
    transcript: { language: paced.language, model: paced.model, words: paced.words },
    speech: [],
    suggestedCuts: [],
    stills: [],
    masks: { person: 'none' },
    faces: 'none',
  });
}

/**
 * A story read by the user's own voiceover keeps analyze's transcript, voice segments and
 * cuts (it is real speech), but the backdrop has nobody in it: no person mask, no face track.
 */
export function asStoryAnalysis(analysis: Analysis): Analysis {
  return { ...analysis, masks: { person: 'none' }, faces: 'none' };
}

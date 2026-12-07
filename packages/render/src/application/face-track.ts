import { FaceTrackSchema } from '@reelsmith/schema';
import type { FaceSample } from '../domain/face-path.js';
import type { FaceTrackSource } from '../ports/face-track-source.port.js';

/** The face-track samples, or why there are none (a sentence for a warning). */
export type FaceSamples =
  { readonly samples: readonly FaceSample[] } | { readonly problem: string };

/** Reads and checks face-track.json; no path, an unreadable file or no face seen is a problem. */
export async function readFaceSamples(
  faceTracks: FaceTrackSource,
  path: string | undefined,
): Promise<FaceSamples> {
  if (path === undefined) return { problem: 'No face track.' };
  const raw = await faceTracks.read(path);
  if (!raw.ok) return { problem: raw.error.message };
  const track = FaceTrackSchema.safeParse(raw.value);
  if (!track.success) return { problem: 'face-track.json is not a valid face track.' };
  const seen = track.data.samples.some((sample) => sample.box !== undefined);
  return seen ? { samples: track.data.samples } : { problem: 'The face track never saw a face.' };
}

import type { FrameRate } from '@reelsmith/schema';

/** What a finished draft window file is: saved beside it as `<name>.json`. */
export interface DraftMeta {
  readonly firstFrame: number;
  readonly frameCount: number;
  readonly fps: FrameRate;
  readonly startMs: number;
  readonly endMs: number;
  readonly mime: string;
}

/** What a finished audio master is: saved beside it as `<name>.json`. */
export interface AudioMeta {
  readonly mime: string;
  readonly primingSec: number;
}

export type StoredMeta = DraftMeta | AudioMeta;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isRate = (value: unknown): value is FrameRate =>
  isRecord(value) && isNumber(value['num']) && isNumber(value['den']) && value['den'] > 0;

/** A saved video meta, or undefined when the JSON is not one (an old format, a bad file). */
export function videoMetaOf(value: unknown): DraftMeta | undefined {
  if (!isRecord(value) || typeof value['mime'] !== 'string' || !isRate(value['fps'])) {
    return undefined;
  }
  const numbers = ['firstFrame', 'frameCount', 'startMs', 'endMs'].every((key) =>
    isNumber(value[key]),
  );
  return numbers ? (value as unknown as DraftMeta) : undefined;
}

/** A saved audio meta, or undefined when the JSON is not one. */
export function audioMetaOf(value: unknown): AudioMeta | undefined {
  if (!isRecord(value) || typeof value['mime'] !== 'string' || !isNumber(value['primingSec'])) {
    return undefined;
  }
  return { mime: value['mime'], primingSec: value['primingSec'] };
}

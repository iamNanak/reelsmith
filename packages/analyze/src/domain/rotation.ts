/** Clockwise degrees a player turns the stored picture to show it upright. */
export type DisplayRotation = 0 | 90 | 180 | 270;

/** The parts of an ffprobe stream that carry rotation. */
export interface RotationFields {
  readonly side_data_list?: readonly { readonly rotation?: number | undefined }[] | undefined;
  readonly tags?: { readonly rotate?: string | undefined } | undefined;
}

const QUARTER_TURNS: readonly DisplayRotation[] = [0, 90, 180, 270];

/**
 * ffprobe reports the display matrix angle counter-clockwise (a phone held upright gives -90);
 * the legacy `rotate` tag is clockwise. Both become clockwise quarter turns here.
 */
export function displayRotation(stream: RotationFields): DisplayRotation {
  const matrix = stream.side_data_list?.find((entry) => entry.rotation !== undefined)?.rotation;
  if (matrix !== undefined) {
    return toQuarterTurn(-matrix);
  }
  const tag = Number(stream.tags?.rotate);
  return Number.isFinite(tag) ? toQuarterTurn(tag) : 0;
}

function toQuarterTurn(clockwiseDegrees: number): DisplayRotation {
  const turns = Math.round(clockwiseDegrees / 90);
  const index = ((turns % 4) + 4) % 4;
  return QUARTER_TURNS[index] ?? 0;
}

export function swapsAxes(rotation: DisplayRotation): boolean {
  return rotation === 90 || rotation === 270;
}

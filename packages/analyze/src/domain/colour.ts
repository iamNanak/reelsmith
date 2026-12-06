export type Transfer = 'sdr' | 'hlg' | 'pq';

/**
 * Maps ffprobe's color_transfer to the HDR family that decides the tone-mapping path.
 * Anything unknown or missing is treated as SDR, which is what players do too.
 */
export function classifyTransfer(colorTransfer: string | undefined): Transfer {
  if (colorTransfer === 'arib-std-b67') {
    return 'hlg';
  }
  if (colorTransfer === 'smpte2084') {
    return 'pq';
  }
  return 'sdr';
}

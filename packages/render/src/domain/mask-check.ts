/**
 * encode sends alpha 255 everywhere when it has no person mask. Drawing such a frame in the
 * masked-speaker pass would paint the whole footage over the cue, so that pass needs to know.
 */
export function hasTransparency(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) return true;
  }
  return false;
}

/** Source-over on unpremultiplied bytes: the maths every fake surface pass shares. */

export interface Source {
  readonly data: ArrayLike<number>;
  readonly at: number;
  /** Multiplies the source alpha (an image's opacity); 1 when absent. */
  readonly opacity?: number;
}

export function blendPixel(target: Uint8Array, at: number, source: Source) {
  const alpha = (source.data[source.at + 3] ?? 0) * (source.opacity ?? 1);
  for (let c = 0; c < 3; c += 1) {
    const src = source.data[source.at + c] ?? 0;
    const dst = target[at + c] ?? 0;
    target[at + c] = Math.round((src * alpha + dst * (255 - alpha)) / 255);
  }
}

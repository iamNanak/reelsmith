// Optional OCR of burned-in captions (for example a PaddleOCR sidecar the user installs).
// Clone works without it: caption case is then reported as 'mixed'. No adapter ships yet;
// the default reader always answers 'unavailable'.

export interface CaptionLine {
  readonly text: string;
  /** Vertical centre of the line: 0 is the top of the frame, 1 the bottom. */
  readonly yFraction: number;
}

export type CaptionTextReading =
  | { readonly kind: 'unavailable'; readonly reason: string }
  | { readonly kind: 'read'; readonly lines: readonly CaptionLine[] };

export interface CaptionTextRequest {
  readonly path: string;
  /** Frame times to read, in ms. */
  readonly atMs: readonly number[];
  readonly signal?: AbortSignal;
}

export interface CaptionTextReader {
  read(request: CaptionTextRequest): Promise<CaptionTextReading>;
}

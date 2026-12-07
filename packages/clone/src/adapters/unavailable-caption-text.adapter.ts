import type { CaptionTextReader } from '../ports/caption-text.port.js';

/**
 * The default caption text reader: no OCR is bundled (an optional PaddleOCR sidecar may come
 * later), so it always answers 'unavailable' and caption case falls back to 'mixed'.
 */
export function createUnavailableCaptionText(): CaptionTextReader {
  return {
    read: () =>
      Promise.resolve({
        kind: 'unavailable',
        reason: 'No OCR reader is installed; caption case is reported as mixed.',
      }),
  };
}

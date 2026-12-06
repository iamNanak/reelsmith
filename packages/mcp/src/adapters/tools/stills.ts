import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { fitImageBudget } from '../../domain/look.js';
import type { Still } from '../../ports/frame-grabber.port.js';

type Content = CallToolResult['content'][number];

/** Labelled JPEG image blocks within the size limits, plus notes about any that were left out. */
export function stillContent(
  stills: readonly Still[],
  labels: readonly string[],
): { content: Content[]; notes: readonly string[] } {
  const decision = fitImageBudget(
    stills.map((still) => still.jpeg.byteLength),
    labels,
  );
  const content = decision.keep.flatMap((i): Content[] => {
    const still = stills[i];
    if (still === undefined) {
      return [];
    }
    return [
      { type: 'text', text: labels[i] ?? '' },
      { type: 'image', data: Buffer.from(still.jpeg).toString('base64'), mimeType: 'image/jpeg' },
    ];
  });
  return { content, notes: decision.notes };
}

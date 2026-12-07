import type { Services } from '../../application/services.js';
import type { StyleInfo } from '../../ports/catalog.port.js';

/** The rule every agent gets (server instructions and tool descriptions). */
export const GUIDE_RULE =
  'Style planning guides are mandatory: when a style has a guide (sent with list_assets, analyze page 1, story and the edit_reel prompt), follow it for every plan in that style, including its check of the render with look before you call the reel done.';

/** A style's planning guide as reply lines; empty when the style has none. */
export function guideLines(style: StyleInfo | undefined): string[] {
  if (style?.guide === undefined) {
    return [];
  }
  return [
    `--- planning guide for style ${style.id}: follow it for every ${style.id} plan ---`,
    style.guide.trim(),
    `--- end of the ${style.id} guide ---`,
  ];
}

/** The guides of every installed style, for replies sent before a style is chosen. */
export async function allGuideLines(services: Services): Promise<string[]> {
  const styles = await services.styles.listStyles();
  return styles.flatMap((style) => guideLines(style));
}

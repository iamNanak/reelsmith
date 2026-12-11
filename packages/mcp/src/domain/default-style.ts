/** The style used when the user names none. */
export const DEFAULT_STYLE_ID = 'mural';

/** Mural when installed, else the first style with a planning guide, else the first one. */
export function defaultStyle<T extends { readonly id: string; readonly guide?: string }>(
  styles: readonly T[],
): T | undefined {
  return (
    styles.find((style) => style.id === DEFAULT_STYLE_ID) ??
    styles.find((style) => style.guide !== undefined) ??
    styles[0]
  );
}

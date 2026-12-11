// Where focus goes when the badge's Retry hides itself (it was just pressed): to the play button,
// not to <body>, so keyboard users keep their place in the player.

export interface Focusable {
  focus(options?: FocusOptions): void;
}

export function keepFocus(req: {
  wasActive: boolean;
  stillShown: boolean;
  fallback: Focusable | undefined;
}): void {
  if (req.wasActive && !req.stillShown) req.fallback?.focus({ preventScroll: true });
}

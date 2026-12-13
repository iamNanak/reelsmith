// Keyboard: Space play/pause, J/K/L shuttle, ←/→ frame step, S cut at playhead, ⌘Z / ⇧⌘Z,
// C comment, ⌘R render, 1–9 tool tabs, -/= zoom. Ignored while typing in a field.

export interface KeyActions {
  readonly toggle: () => void;
  readonly shuttle: (rate: number) => void;
  readonly step: (frames: number) => void;
  readonly cutAtPlayhead: () => void;
  readonly comment: () => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly render: () => void;
  readonly tab: (index: number) => void;
  readonly zoom: (factor: number) => void;
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** J/L speed up on repeat presses (1×, 2×, 4×); K stops. */
function shuttleRate(previous: number, key: 'j' | 'l'): number {
  const dir = key === 'l' ? 1 : -1;
  if (Math.sign(previous) !== dir) return dir;
  return Math.max(-4, Math.min(4, previous * 2));
}

export function keyFor(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>,
): string {
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return `${mod ? 'mod+' : ''}${event.shiftKey && mod ? 'shift+' : ''}${key}`;
}

/** The J/K/L press count. Space resets it, so L after Space starts again at 1×. */
export function createShuttle() {
  let rate = 0;
  return {
    press: (key: 'j' | 'l'): number => (rate = shuttleRate(rate, key)),
    stop: (): number => (rate = 0),
    reset: (): void => {
      rate = 0;
    },
  };
}

function shuttleKeys(actions: KeyActions): Record<string, () => void> {
  const shuttle = createShuttle();
  const go = (key: 'j' | 'l') => () => {
    actions.shuttle(shuttle.press(key));
  };
  const toggle = () => {
    shuttle.reset();
    actions.toggle();
  };
  const stop = () => {
    actions.shuttle(shuttle.stop());
  };
  return { j: go('j'), k: stop, l: go('l'), ' ': toggle };
}

function keyTable(actions: KeyActions): Record<string, () => void> {
  const table: Record<string, () => void> = {
    ...shuttleKeys(actions),
    ArrowLeft: () => {
      actions.step(-1);
    },
    ArrowRight: () => {
      actions.step(1);
    },
    s: actions.cutAtPlayhead,
    c: actions.comment,
    'mod+z': actions.undo,
    'mod+shift+z': actions.redo,
    'mod+r': actions.render,
    '-': () => {
      actions.zoom(1 / 1.5);
    },
    '=': () => {
      actions.zoom(1.5);
    },
  };
  for (let i = 1; i <= 9; i++) {
    table[String(i)] = () => {
      actions.tab(i - 1);
    };
  }
  return table;
}

export function bindKeys(actions: KeyActions): () => void {
  const table = keyTable(actions);
  const onKey = (event: KeyboardEvent) => {
    if (typing(event.target)) return;
    const run = table[keyFor(event)];
    if (run === undefined) return;
    event.preventDefault();
    run();
  };
  document.addEventListener('keydown', onKey);
  return () => {
    document.removeEventListener('keydown', onKey);
  };
}

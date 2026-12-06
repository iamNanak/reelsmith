import { engineError, err, ok, type EngineError, type Result } from '@reelsmith/schema';
import { isObject, numberField, objectsIn, stringField } from './lottie-json.js';

/**
 * The designer marks three stretches of the Lottie timeline with markers: `in` (entrance),
 * `hold` (stays while the words are spoken; 0 frames = freeze, longer = loop) and `out` (exit).
 * A template with several cue groups names them `<group>.in` etc.; one group may use plain names.
 */
export interface PhaseSpan {
  readonly startFrame: number;
  readonly durationFrames: number;
}

export interface CueMarkers {
  /** The Lottie's own frame rate (`fr`), independent of the video's. */
  readonly fps: number;
  readonly in: PhaseSpan;
  readonly hold: PhaseSpan;
  readonly out: PhaseSpan;
}

const PHASES = ['in', 'hold', 'out'] as const;

function readMarkers(root: unknown): Map<string, PhaseSpan> {
  const markers = isObject(root) ? objectsIn(root.markers) : [];
  const spans = new Map<string, PhaseSpan>();
  for (const marker of markers) {
    const name = stringField(marker, 'cm');
    const startFrame = numberField(marker, 'tm');
    if (name !== undefined && startFrame !== undefined) {
      spans.set(name, { startFrame, durationFrames: Math.max(0, numberField(marker, 'dr') ?? 0) });
    }
  }
  return spans;
}

function pick(spans: Map<string, PhaseSpan>, group: string) {
  const grouped = PHASES.map((phase) => spans.get(`${group}.${phase}`));
  const plain = PHASES.map((phase) => spans.get(phase));
  return grouped.every((span) => span !== undefined) ? grouped : plain;
}

function inOrder(phases: readonly PhaseSpan[]): boolean {
  return phases.every((span, index) => {
    const next = phases[index + 1];
    return next === undefined || span.startFrame + span.durationFrames <= next.startFrame;
  });
}

function invalid(message: string): EngineError {
  return engineError(
    'TEMPLATE_INVALID',
    message,
    'Add Lottie markers named in, hold and out (or <group>.in/hold/out) in that order.',
  );
}

export function readCueMarkers(root: unknown, group: string): Result<CueMarkers, EngineError> {
  const fps = isObject(root) ? numberField(root, 'fr') : undefined;
  if (fps === undefined || fps <= 0) return err(invalid('template.json has no frame rate (fr).'));
  const [inSpan, hold, out] = pick(readMarkers(root), group);
  if (inSpan === undefined || hold === undefined || out === undefined) {
    const names = PHASES.map((phase) => `${group}.${phase}`).join(', ');
    return err(invalid(`template.json needs markers in, hold, out (or ${names}).`));
  }
  if (!inOrder([inSpan, hold, out])) {
    return err(invalid(`Markers for "${group}" overlap or are out of order.`));
  }
  return ok({ fps, in: inSpan, hold, out });
}

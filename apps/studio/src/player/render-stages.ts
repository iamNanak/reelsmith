// The four chips of the render animation, from the job's real `stage`.

export const STAGES = [
  { id: 'analyze', label: 'Analyse' },
  { id: 'compose', label: 'Compose' },
  { id: 'encode', label: 'Encode' },
  { id: 'share', label: 'Share copy' },
] as const;

export type StageId = (typeof STAGES)[number]['id'];

/** "9:16 render" → compose. Multi-canvas stages carry the canvas first, so the last word counts. */
export function stageOf(stage: string, state: string): StageId {
  if (state === 'succeeded') return 'share';
  const word = stage.trim().split(/\s+/).pop() ?? '';
  if (word === 'render') return 'compose';
  if (word === 'encode' || word === 'loudness' || word === 'done') return 'encode';
  if (word === 'share') return 'share';
  return 'analyze';
}

export function stageIndex(id: StageId): number {
  return STAGES.findIndex((s) => s.id === id);
}

/** Percent never goes backwards inside one job (a new canvas restarts its own stages). */
export function monotonic(previous: number, next: number): number {
  return Math.max(previous, Math.min(100, Math.max(0, next)));
}

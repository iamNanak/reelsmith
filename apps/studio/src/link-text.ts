// Words for a running link download. Pure, so the progress text is easy to test.
import type { JobView } from './api.js';

const STAGE_WORDS: Readonly<Record<string, string>> = { merging: 'Merging', saving: 'Saving' };

/**
 * One word for the engine's stage: checking and downloading both read as Downloading. Also takes
 * the word itself back (startLink keeps the word in analyzeJob.stage).
 */
export function stageWord(stage: string): string {
  return STAGE_WORDS[stage.toLowerCase()] ?? 'Downloading';
}

/** "Downloading · 42%"; the one word alone before any progress and while merging or saving. */
export function downloadLabel(job: JobView): string {
  const word = stageWord(job.stage);
  if (word !== 'Downloading' || job.percent <= 0) return word;
  return `${word} · ${String(Math.round(job.percent))}%`;
}

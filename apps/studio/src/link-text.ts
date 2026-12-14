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

function megabytes(bytes: number): string {
  return `${String(Math.round(bytes / 1_000_000))} MB`;
}

/** "Downloading · 42% (210 MB of 500 MB)"; the sizes only when the total is known. */
export function downloadLabel(job: JobView, totalBytes?: number): string {
  const word = stageWord(job.stage);
  if (word !== 'Downloading' || job.percent <= 0) return word;
  const percent = Math.round(job.percent);
  if (totalBytes === undefined || totalBytes <= 0) return `${word} · ${String(percent)}%`;
  const done = (totalBytes * job.percent) / 100;
  return `${word} · ${String(percent)}% (${megabytes(done)} of ${megabytes(totalBytes)})`;
}

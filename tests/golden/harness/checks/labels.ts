// Hand-made word timings exported from Audacity ("Export Labels" → labels.txt).
import { err, ok, type Result } from '@reelsmith/schema';

export interface WordLabel {
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
}

function parseLine(line: string, lineNo: number): Result<WordLabel, string> {
  const [start = '', end = '', ...rest] = line.split('\t');
  const text = rest.join('\t').trim();
  const startS = Number(start);
  const endS = Number(end);
  const where = `labels.txt line ${String(lineNo)}`;
  if (start.trim() === '' || end.trim() === '' || Number.isNaN(startS) || Number.isNaN(endS)) {
    return err(`${where}: expected "start<TAB>end<TAB>word" in seconds, got "${line}"`);
  }
  if (text === '') {
    return err(`${where}: the label has no word`);
  }
  if (endS < startS) {
    return err(`${where}: end ${end} is before start ${start}`);
  }
  return ok({ startMs: Math.round(startS * 1000), endMs: Math.round(endS * 1000), text });
}

/**
 * Parses Audacity's label export: one "start\tend\tword" line per word, decimal seconds.
 * Blank lines and Audacity's spectral lines (starting with "\") are skipped.
 */
export function parseAudacityLabels(text: string): Result<WordLabel[], string> {
  const labels: WordLabel[] = [];
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (line.trim() === '' || line.startsWith('\\')) continue;
    const parsed = parseLine(line, index + 1);
    if (!parsed.ok) return parsed;
    labels.push(parsed.value);
  }
  return labels.length === 0 ? err('labels.txt has no labels') : ok(labels);
}

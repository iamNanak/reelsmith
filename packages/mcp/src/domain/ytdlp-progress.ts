/** One parsed `RSP` line from yt-dlp's progress template. */
export interface ProgressLine {
  readonly status: string;
  readonly downloaded?: number;
  readonly total?: number;
  readonly formatId: string;
}

export interface ProgressTracker {
  /** The download-stage percent (0 to 95), or undefined while nothing is known. */
  update(line: ProgressLine): number | undefined;
}

/** The most the download stage reports; merging and saving use the rest. */
const DOWNLOAD_STAGE_MAX = 95;
/**
 * Without an expected total the first format's own size is the whole total, so it would hit
 * 95 while the next format (audio) has not started; hold back until the total is known.
 */
const GUESSED_TOTAL_MAX = 80;

function toNumber(field: string | undefined): number | undefined {
  if (field === undefined || field === 'NA') return undefined;
  const n = Number(field);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Reads `RSP <status> <downloaded_bytes> <total_bytes> <total_bytes_estimate> <format_id>`.
 * Any number may be "NA". Other lines (yt-dlp prints plenty) give undefined.
 */
export function parseProgressLine(line: string): ProgressLine | undefined {
  const parts = line.trim().split(/\s+/);
  if (parts.length !== 6 || parts[0] !== 'RSP') return undefined;
  const [, status, downloaded, total, estimate, formatId] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const known = toNumber(total) ?? toNumber(estimate);
  const done = toNumber(downloaded);
  return {
    status,
    ...(done === undefined ? {} : { downloaded: done }),
    ...(known === undefined ? {} : { total: known }),
    formatId,
  };
}

/**
 * Folds the lines of one or more formats (yt-dlp fetches them one after another) into one
 * percent. With no expected total it divides by the totals the lines themselves report.
 */
export function createProgressTracker(expectedTotalBytes?: number): ProgressTracker {
  const doneByFormat = new Map<string, number>();
  const totalByFormat = new Map<string, number>();
  let best: number | undefined;

  const sum = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);

  return {
    update(line) {
      const done = Math.max(doneByFormat.get(line.formatId) ?? 0, line.downloaded ?? 0);
      doneByFormat.set(line.formatId, done);
      if (line.total !== undefined) totalByFormat.set(line.formatId, line.total);
      const denominator = expectedTotalBytes ?? sum(totalByFormat);
      if (!(denominator > 0)) return best;
      const cap = expectedTotalBytes === undefined ? GUESSED_TOTAL_MAX : DOWNLOAD_STAGE_MAX;
      const percent = Math.min(cap, (sum(doneByFormat) / denominator) * cap);
      best = Math.max(best ?? 0, percent);
      return best;
    },
  };
}

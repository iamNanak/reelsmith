import type { SubtitleCue } from './subtitle-cues.js';

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function clock(ms: number, separator: string): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / MS_PER_HOUR);
  const minutes = Math.floor((total % MS_PER_HOUR) / MS_PER_MINUTE);
  const seconds = Math.floor((total % MS_PER_MINUTE) / MS_PER_SECOND);
  const millis = total % MS_PER_SECOND;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${separator}${pad(millis, 3)}`;
}

/** `HH:MM:SS,mmm`: the SubRip time. */
export function srtTime(ms: number): string {
  return clock(ms, ',');
}

/** `HH:MM:SS.mmm`: the WebVTT time (hours always written). */
export function vttTime(ms: number): string {
  return clock(ms, '.');
}

/** `-->` inside text would read as a timing line, so it becomes an arrow. */
function plainText(line: string): string {
  return line.replaceAll('-->', '→');
}

function vttText(line: string): string {
  return plainText(line).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** SubRip file: numbered from 1, CRLF line endings, no BOM. Empty cue list gives ''. */
export function formatSrt(cues: readonly SubtitleCue[]): string {
  return cues
    .map((cue, index) => {
      const timing = `${srtTime(cue.startMs)} --> ${srtTime(cue.endMs)}`;
      return [String(index + 1), timing, ...cue.lines.map(plainText)].join('\r\n') + '\r\n\r\n';
    })
    .join('');
}

/** WebVTT file: header, LF line endings, no BOM, text escaped. */
export function formatVtt(cues: readonly SubtitleCue[]): string {
  const body = cues.map((cue) => {
    const timing = `${vttTime(cue.startMs)} --> ${vttTime(cue.endMs)}`;
    return [timing, ...cue.lines.map(vttText)].join('\n') + '\n\n';
  });
  return `WEBVTT\n\n${body.join('')}`;
}

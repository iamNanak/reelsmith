import { ease } from '@reelsmith/viz';

/** The hook card's big number: counts from `from` to `to`, shown with a prefix, suffix and digit grouping. */
export interface HookCount {
  readonly from: number;
  readonly to: number;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly grouping: 'western' | 'indian' | 'none';
}

/** Digits after the point in `to`, capped at 2: a count to 12.5 shows one decimal, to 100 shows none. */
function decimalsOf(to: number): number {
  const fraction = String(Math.abs(to)).split('.')[1];
  return Math.min(2, fraction === undefined ? 0 : fraction.length);
}

/**
 * Digit grouping is done by hand, never with Intl, so the text is the same on every machine
 * whatever its locale or ICU build. Indian style: last three digits, then pairs (72,71,947).
 */
function groupDigits(digits: string, grouping: HookCount['grouping']): string {
  if (grouping === 'none' || digits.length <= 3) return digits;
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  const size = grouping === 'indian' ? 2 : 3;
  const parts: string[] = [];
  for (let end = head.length; end > 0; end -= size) {
    parts.unshift(head.slice(Math.max(0, end - size), end));
  }
  return `${parts.join(',')},${tail}`;
}

/** The text for one frame's value: rounded to the decimals of `to`, grouped, with prefix and suffix. */
export function formatCount(value: number, count: HookCount): string {
  const fixed = Math.abs(value).toFixed(decimalsOf(count.to));
  const [whole = '0', fraction] = fixed.split('.');
  const number =
    groupDigits(whole, count.grouping) + (fraction === undefined ? '' : `.${fraction}`);
  const isNegative = value < 0 && Number(fixed) !== 0;
  return `${isNegative ? '-' : ''}${count.prefix ?? ''}${number}${count.suffix ?? ''}`;
}

/** The number at a point in the count-up: slows into `to`, never passes it, exactly `to` at the end. */
export function countAt(count: HookCount, progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  if (p >= 1) return count.to;
  const value = count.from + (count.to - count.from) * ease({ kind: 'cubic-out' }, p);
  const low = Math.min(count.from, count.to);
  const high = Math.max(count.from, count.to);
  return Math.min(high, Math.max(low, value));
}

/**
 * Width of the widest string the count shows (its `from` or `to`) at `fontPx`, measured by the
 * caller's font. The plate is sized to it once, so its width never changes while counting.
 */
export function countWidth(
  count: HookCount,
  measure: (text: string, fontPx: number) => number,
  fontPx: number,
): number {
  const strings = [formatCount(count.to, count), formatCount(count.from, count)];
  return Math.max(...strings.map((text) => measure(text, fontPx)));
}

/**
 * Numbers as a viewer hears them: "3.2M", not "3,214,889". Pure, locale-independent.
 */

interface Scale {
  readonly divisor: number;
  readonly suffix: string;
}

const SCALES: readonly Scale[] = [
  { divisor: 1e12, suffix: 'T' },
  { divisor: 1e9, suffix: 'B' },
  { divisor: 1e6, suffix: 'M' },
  { divisor: 1e4, suffix: 'K' },
];

const CURRENCY_PREFIX: Readonly<Record<string, string>> = {
  USD: '$',
  $: '$',
  EUR: '€',
  '€': '€',
  GBP: '£',
  '£': '£',
  INR: '₹',
  '₹': '₹',
  JPY: '¥',
  '¥': '¥',
};

/** The scale a value is shown in (K from 10,000 up, so 2,000 stays "2,000"). */
function scaleFor(value: number): Scale {
  const abs = Math.abs(value);
  const scale = SCALES.find((s) => abs >= s.divisor);
  if (scale === undefined) return { divisor: 1, suffix: '' };
  return scale.suffix === 'K' ? { divisor: 1e3, suffix: 'K' } : scale;
}

/** One decimal below 10 of the unit ("3.2M", "4.5"), none from 10 up ("12M", "640"). */
function decimalsFor(scaled: number): number {
  return Math.abs(scaled) < 10 && !Number.isInteger(scaled) ? 1 : 0;
}

function groupThousands(text: string): string {
  const [whole = '', fraction] = text.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? `${sign}${digits}` : `${sign}${digits}.${fraction}`;
}

function trimZero(text: string): string {
  return text.endsWith('.0') ? text.slice(0, -2) : text;
}

/** The number part only, rounded for speech. */
export function roundForSpeech(value: number): string {
  const scale = scaleFor(value);
  const scaled = value / scale.divisor;
  const fixed = trimZero(scaled.toFixed(decimalsFor(scaled)));
  return `${groupThousands(fixed)}${scale.suffix}`;
}

/** Adds a unit: "$29", "68%", "3x", "12K users". */
export function withUnit(number: string, unit: string | undefined): string {
  if (unit === undefined || unit === '') return number;
  const prefix = CURRENCY_PREFIX[unit];
  if (prefix !== undefined) {
    return number.startsWith('-') ? `-${prefix}${number.slice(1)}` : `${prefix}${number}`;
  }
  if (unit === '%' || unit.toLowerCase() === 'x') return `${number}${unit.toLowerCase()}`;
  return `${number} ${unit}`;
}

/** Value rounded for speech with its unit. */
export function formatForSpeech(value: number, unit?: string): string {
  return withUnit(roundForSpeech(value), unit);
}

/**
 * A tweened value shown in the scale and precision of where it lands, so a counter heading
 * for 3.2M reads "1.6M" on the way, never "1,600,000".
 */
export function formatLike(value: number, final: number, unit?: string): string {
  const scale = scaleFor(final);
  const decimals = decimalsFor(final / scale.divisor);
  const fixed = trimZero((value / scale.divisor).toFixed(decimals));
  return withUnit(`${groupThousands(fixed)}${scale.suffix}`, unit);
}

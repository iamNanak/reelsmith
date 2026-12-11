// Ported from 0xpratzyy/subtle (scripts/spoken_numbers.py, group_digits and _fmt), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.

/** 5000 → "5,000"; Indian grouping: 1500000 → "15,00,000". */
export function groupDigits(whole: number, indian: boolean): string {
  const digits = String(Math.trunc(whole));
  const groups: string[] = [digits.slice(-3)];
  let head = digits.slice(0, -3);
  const size = indian ? 2 : 3;
  while (head.length > 0) {
    groups.unshift(head.slice(-size));
    head = head.slice(0, -size);
  }
  return groups.join(',');
}

export interface FormatRules {
  /** Group the Indian way (₹, lakh, crore, Hindi speech). */
  readonly indian: boolean;
  /** 1900–2099 stays a bare year ("2024", not "2,024"). */
  readonly yearOk: boolean;
  /** An amount of money with cents keeps two decimals ($3.50, not $3.5). */
  readonly money: boolean;
}

/** A number as caption text. */
export function formatNumber(value: number, rules: FormatRules): string {
  if (!Number.isInteger(value)) {
    const fixed = rules.money ? value.toFixed(2) : value.toFixed(4).replace(/0+$/u, '');
    const [whole = '0', fraction = ''] = fixed.split('.');
    return `${groupDigits(Number(whole), rules.indian)}.${fraction}`;
  }
  if (rules.yearOk && value >= 1900 && value <= 2099) return String(value);
  return groupDigits(value, rules.indian);
}

// Ported from 0xpratzyy/subtle (scripts/spoken_numbers.py, _read_number), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.
import {
  CURRENCY_WORDS,
  DIGIT_MULTIPLIERS,
  FRACTION_WORDS,
  ONES,
  PERCENT_WORDS,
  ROMAN_HINDI_ONES,
  TENS,
  WORD_MULTIPLIERS,
} from './spoken-number-lexicon.js';

/** A number read from word keys: "five thousand" is 5000, "five million" is 5 + `million`. */
export interface NumberRead {
  readonly value: number;
  /** A multiplier kept as a word ("million", "crore"). */
  readonly big?: string;
  /** Index after the last word read. */
  readonly end: number;
  /** At least one number word (not digits) was read. */
  readonly spelled: boolean;
  /** Number words and digit tokens read ("and" is not counted). */
  readonly used: number;
  /** Said as a year pair ("nineteen ninety one"). */
  readonly isYear: boolean;
  /** The last digit multiplier read (1000 in "ten thousand"), for ranges. */
  readonly multiplier?: number;
  /** A lakh was read: the digits group the Indian way. */
  readonly indian: boolean;
}

interface State {
  total: number;
  cur: number | undefined;
  used: number;
  spelled: boolean;
  any: boolean;
  yearPair: number | undefined;
  big: string | undefined;
  multiplier: number | undefined;
  indian: boolean;
  done: boolean;
}

const DIGITS = /^\d[\d,]*(?:\.\d+)?$/u;

/** "5,000" / "5000" / "3.5" → the number, or undefined. */
export function parseDigits(core: string): number | undefined {
  return DIGITS.test(core) ? Number(core.replaceAll(',', '')) : undefined;
}

const isRound = (cur: number | undefined, step: number) =>
  cur !== undefined && Number.isInteger(cur) && cur >= step && cur % step === 0;

/** A year pair starts: "nineteen" then "ninety", or "twenty" then "twenty". */
function startsYear(state: State, value: number): boolean {
  const { cur } = state;
  return (
    cur !== undefined &&
    cur >= 10 &&
    cur <= 99 &&
    value >= 10 &&
    state.yearPair === undefined &&
    state.total === 0
  );
}

function addOnes(state: State, value: number): boolean {
  const { cur } = state;
  if (cur === undefined) state.cur = value;
  else if (isRound(cur, 10) && cur < 100 && value > 0 && value < 10) state.cur = cur + value;
  else if (isRound(cur, 100)) state.cur = cur + value;
  else if (startsYear(state, value)) [state.yearPair, state.cur] = [cur, value];
  else return false;
  return true;
}

function addTens(state: State, value: number): boolean {
  const { cur } = state;
  if (cur === undefined) state.cur = value;
  else if (isRound(cur, 100)) state.cur = cur + value;
  else if (startsYear(state, value)) [state.yearPair, state.cur] = [cur, value];
  else return false;
  return true;
}

function multiply(state: State, by: number): boolean {
  const { cur } = state;
  if (cur === undefined) return false;
  if (by === 100) {
    if (state.yearPair !== undefined || !Number.isInteger(cur)) return false;
    state.cur = cur * 100;
  } else {
    state.total += cur * by;
    state.cur = undefined;
  }
  state.multiplier = by;
  state.indian ||= by === 100_000;
  return true;
}

const multipliesNext = (keys: readonly string[], at: number) => {
  const next = keys[at + 1] ?? '';
  const money = next in CURRENCY_WORDS || PERCENT_WORDS.has(next);
  return next in DIGIT_MULTIPLIERS || next in WORD_MULTIPLIERS || money;
};

/** A word that only counts in front of a multiplier, currency or percent: "do lakh", "bees percent". */
function beforeMultiplier(keys: readonly string[], at: number): number | undefined {
  const key = keys[at] ?? '';
  const value = ROMAN_HINDI_ONES[key] ?? FRACTION_WORDS[key];
  return value !== undefined && multipliesNext(keys, at) ? value : undefined;
}

/** "point five": the digits after the point, and how many words they took. */
function fraction(keys: readonly string[], from: number): { digits: string; count: number } {
  let digits = '';
  let at = from;
  for (;;) {
    const key = keys[at] ?? '';
    const one = ONES[key];
    if (one !== undefined && one < 10) digits += String(one);
    else if (/^\d+$/u.test(key)) digits += key;
    else break;
    at += 1;
  }
  return { digits, count: at - from };
}

/** Consumes the words at `at` into the state; how many it took, 0 to stop. */
type Step = (state: State, keys: readonly string[], at: number) => number;

const spelledWord: Step = (state, keys, at) => {
  const key = keys[at] ?? '';
  const one = ONES[key];
  const ten = TENS[key];
  const hindi = state.cur === undefined ? beforeMultiplier(keys, at) : undefined;
  let took = false;
  if (one !== undefined && !(one === 0 && state.any)) took = addOnes(state, one);
  else if (ten !== undefined) took = addTens(state, ten);
  else if (hindi !== undefined) took = addOnes(state, hindi);
  if (!took) return 0;
  state.any = state.spelled = true;
  return 1;
};

const digitWord: Step = (state, keys, at) => {
  const value = parseDigits(keys[at] ?? '');
  if (value === undefined || state.cur !== undefined || state.any) return 0;
  state.cur = value;
  state.any = true;
  return 1;
};

const multiplierWord: Step = (state, keys, at) => {
  const key = keys[at] ?? '';
  const digit = DIGIT_MULTIPLIERS[key];
  if (digit !== undefined) {
    if (!multiply(state, digit)) return 0;
    state.spelled = true;
    return 1;
  }
  const big = WORD_MULTIPLIERS[key];
  if (big === undefined || state.big !== undefined) return 0;
  if (state.cur === undefined && state.total === 0) return 0;
  state.indian ||= big === 'crore';
  state.big = big;
  state.spelled = state.done = true;
  return 1;
};

/** "five hundred and twenty": the "and" is skipped, never counted. */
const andWord: Step = (state, keys, at) => {
  if (keys[at] !== 'and' || !state.any) return 0;
  const next = keys[at + 1] ?? '';
  if (!(next in ONES || next in TENS)) return 0;
  const round = isRound(state.cur, 100) || (state.cur === undefined && state.total > 0);
  return round ? -1 : 0;
};

const pointWord: Step = (state, keys, at) => {
  if (keys[at] !== 'point' || state.cur === undefined) return 0;
  const { digits, count } = fraction(keys, at + 1);
  if (count === 0) return 0;
  state.cur = Number(`${String(Math.trunc(state.cur))}.${digits}`);
  state.spelled = true;
  return count + 1;
};

const STEPS: readonly Step[] = [digitWord, spelledWord, multiplierWord, andWord, pointWord];

/** The value said so far; undefined for a year pair that is not a year. */
function valueOf(state: State): number | undefined {
  const { yearPair, cur } = state;
  if (yearPair === undefined) return state.total + (cur ?? 0);
  if (cur === undefined || state.total > 0) return undefined;
  const year = yearPair * 100 + cur;
  return year >= 1100 && year <= 2099 ? year : undefined;
}

function finish(state: State, end: number): NumberRead | undefined {
  const value = state.any ? valueOf(state) : undefined;
  if (value === undefined) return undefined;
  const { spelled, used, indian } = state;
  const read = { value, end, spelled, used, isYear: state.yearPair !== undefined, indian };
  const big = state.big === undefined ? {} : { big: state.big };
  const multiplier = state.multiplier === undefined ? {} : { multiplier: state.multiplier };
  return { ...read, ...big, ...multiplier };
}

/** Reads the number that starts at `keys[start]`; undefined when none does. */
export function readNumber(keys: readonly string[], start: number): NumberRead | undefined {
  const state: State = {
    total: 0,
    cur: undefined,
    used: 0,
    spelled: false,
    any: false,
    yearPair: undefined,
    big: undefined,
    multiplier: undefined,
    indian: false,
    done: false,
  };
  let at = start;
  while (at < keys.length && !state.done) {
    const took = STEPS.reduce((count, step) => count || step(state, keys, at), 0);
    if (took === 0) break;
    // An "and" (-1) moves on one word without counting.
    state.used += took > 0 ? took : 0;
    at += Math.abs(took);
  }
  return finish(state, at);
}

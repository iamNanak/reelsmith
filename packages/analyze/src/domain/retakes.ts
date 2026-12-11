/*
 * Ported from MakeMyClip/editor, src/timeline/transcript.ts (findRetakes).
 * Copyright (c) 2026 MakeMyClip. Licensed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Modified for Reelsmith: works on TranscriptWord indices, and keeps combining marks so
 * Devanagari words compare correctly.
 */

/** The fields of a transcript word this module reads. */
export interface RetakeWord {
  readonly i: number;
  readonly text: string;
}

/** A phrase said and then said again right away; `fromIndex..toIndex` is the earlier take. */
export interface Retake {
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly text: string;
}

/** Longest phrase checked for an immediate repeat. */
const MAX_RETAKE_WORDS = 12;

/** NFC, lower case, letters, combining marks and digits only ("Store." equals "store"). */
export function retakeKey(text: string): string {
  return text
    .normalize('NFC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

/**
 * Phrases of two or more words immediately said again ("I want to show, I want to show you"),
 * longest first. The earlier take is reported: the later one is usually the take kept. A run of
 * one word ("no no no", "very very") is emphasis and is left alone.
 */
export function findRetakes(words: readonly RetakeWord[]): Retake[] {
  const keys = words.map((word) => retakeKey(word.text));
  const retakes: Retake[] = [];
  let at = 0;
  while (at < words.length) {
    const length = repeatLength(keys, at);
    const first = words[at];
    const last = words[at + length - 1];
    if (length > 0 && first !== undefined && last !== undefined) {
      const text = words
        .slice(at, at + length)
        .map((word) => word.text)
        .join(' ');
      retakes.push({ fromIndex: first.i, toIndex: last.i, text });
      at += length;
    } else {
      at += 1;
    }
  }
  return retakes;
}

/** Words in the longest phrase starting at `at` that is said again right after; 0 if none. */
function repeatLength(keys: readonly string[], at: number): number {
  for (let n = Math.min(MAX_RETAKE_WORDS, Math.floor((keys.length - at) / 2)); n >= 2; n--) {
    const take = keys.slice(at, at + n);
    const again = keys.slice(at + n, at + 2 * n);
    const same = take.every((key, k) => key !== '' && key === again[k]);
    if (same && new Set(take).size > 1) {
      return n;
    }
  }
  return 0;
}

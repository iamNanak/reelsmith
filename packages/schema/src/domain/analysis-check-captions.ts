import type { Analysis, TranscriptWord } from './analysis.js';
import type { Captions } from './caption.js';
import { isInsideSpans } from './cut-spans.js';
import { formatPath, type PlanIssue } from './issues.js';
import type { TimeRange } from './time.js';

export interface CaptionWordsInput {
  readonly captions: Captions;
  /** The plan's cuts merged with mergeCutRanges. */
  readonly spans: readonly TimeRange[];
  readonly media: Pick<Analysis['media'], 'hasAudio'>;
  readonly words: readonly TranscriptWord[];
}

/** NO_SPEECH, plus WORD_OUT_OF_RANGE and WORD_CUT for each emphasis and override index. */
export function checkCaptionWords(input: CaptionWordsInput): PlanIssue[] {
  const { captions } = input;
  const refs = [
    ...captions.emphasis.map((word, i) => ({ word, path: ['captions', 'emphasis', i] })),
    ...captions.overrides.map((o, i) => ({
      word: o.word,
      path: ['captions', 'overrides', i, 'word'],
    })),
  ];
  const issues = refs.flatMap(({ word, path }) => wordRefIssues(input, word, formatPath(path)));
  if (captions.enabled && (!input.media.hasAudio || input.words.length === 0)) {
    issues.unshift({
      severity: 'warning',
      code: 'NO_SPEECH',
      path: 'captions',
      message: 'Captions are on, but the clip has no transcribed speech, so they will be empty.',
      hint: 'Set captions.enabled to false, or use a clip with speech.',
    });
  }
  return issues;
}

function wordRefIssues(input: CaptionWordsInput, index: number, path: string): PlanIssue[] {
  const word = input.words[index];
  if (word === undefined) {
    const count = input.words.length;
    return [
      {
        severity: 'error',
        code: 'WORD_OUT_OF_RANGE',
        path,
        message: `Word ${String(index)} does not exist; the transcript has ${String(count)} words.`,
        hint: count === 0 ? 'Remove this index.' : `Use an index from 0 to ${String(count - 1)}.`,
      },
    ];
  }
  if (!isInsideSpans(word.range, input.spans)) {
    return [];
  }
  return [
    {
      severity: 'warning',
      code: 'WORD_CUT',
      path,
      message: `Word ${String(index)} ("${word.text}") is removed by the cuts, so it will not appear.`,
      hint: 'Remove this index, or shorten the cut so the word is kept.',
    },
  ];
}

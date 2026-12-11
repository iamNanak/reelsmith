import { describe, expect, it } from 'vitest';
import { dropHallucinations } from './hallucinations.js';
import type { RawWord } from './tokens-to-words.js';

function raw(text: string, startMs: number, confidence = 0.9): RawWord {
  return { text, startMs, endMs: startMs + 200, confidence };
}

const texts = (words: readonly RawWord[]) => words.map((w) => w.text);
const allSpeech = [{ startMs: 0, endMs: 100_000 }];

describe('dropHallucinations', () => {
  it('drops bracketed sound tags and music symbols, also across words', () => {
    const words = [
      raw('[Music]', 0),
      raw('Hi', 300),
      raw('♪', 600),
      raw('(upbeat', 900),
      raw('music)', 1100),
      raw('[BLANK_AUDIO]', 1300),
      raw('there.', 1500),
      raw('*laughs*', 1700),
    ];
    expect(texts(dropHallucinations(words, { speech: allSpeech }))).toEqual(['Hi', 'there.']);
  });

  it('collapses a word repeated five or more times in a row to one', () => {
    const loop = Array.from({ length: 40 }, (_, k) => raw('नहीं', 1000 + k * 250));
    const words = [raw('तो', 0), ...loop, raw('ठीक', 20_000)];
    expect(texts(dropHallucinations(words, { speech: allSpeech }))).toEqual(['तो', 'नहीं', 'ठीक']);
  });

  it('collapses a repeated phrase loop', () => {
    const phrase = ['thank', 'you', 'so', 'much.'];
    const loop = Array.from({ length: 24 }, (_, k) => raw(phrase[k % 4] ?? '', k * 250));
    expect(texts(dropHallucinations(loop, { speech: allSpeech }))).toEqual(phrase);
  });

  it('collapses a whole sentence repeated three or more times (measured on a long source)', () => {
    const sentence = 'I am going to show you how to make a video.'.split(' ');
    const loop = Array.from({ length: sentence.length * 7 }, (_, k) =>
      raw(sentence[k % sentence.length] ?? '', k * 250),
    );
    const words = [...loop, raw('How', 30_000), raw('has', 30_250)];
    expect(texts(dropHallucinations(words, { speech: allSpeech }))).toEqual([
      ...sentence,
      'How',
      'has',
    ]);
  });

  it('keeps a long phrase said twice', () => {
    const phrase = 'we will fight on the beaches'.split(' ');
    const words = [...phrase, ...phrase].map((t, k) => raw(t, k * 250));
    expect(dropHallucinations(words, { speech: allSpeech })).toHaveLength(12);
  });

  it('keeps a real stutter of three repeats', () => {
    const words = [raw('what,', 0), raw('what,', 300), raw('what', 600), raw('happened', 900)];
    expect(texts(dropHallucinations(words, { speech: allSpeech }))).toEqual([
      'what,',
      'what,',
      'what',
      'happened',
    ]);
  });

  it('drops words far from any speech and low-confidence words mostly outside it', () => {
    const speech = [{ startMs: 1000, endMs: 3000 }];
    const words = [
      raw('Thank', 8000, 0.95),
      raw('edge', 2900, 0.9),
      raw('mumble', 3050, 0.2),
      raw('fine', 1500, 0.1),
      raw('pad', 3100, 0.9),
    ];
    expect(texts(dropHallucinations(words, { speech }))).toEqual(['edge', 'fine', 'pad']);
  });

  it('drops every word when the clip has no speech at all (music only)', () => {
    expect(dropHallucinations([raw('Thank', 0), raw('you.', 300)], { speech: [] })).toEqual([]);
  });

  it('skips the speech rules when voice activity is unknown', () => {
    expect(texts(dropHallucinations([raw('Thank', 0, 0.1)], {}))).toEqual(['Thank']);
  });
});

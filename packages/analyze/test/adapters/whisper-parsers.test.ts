import { describe, expect, it } from 'vitest';
import { parseVadSegments } from '../../src/adapters/whisper.adapter.js';
import { byteStringToBytes, parseWhisperJson } from '../../src/adapters/whisper-json.js';
import { tokensToWords } from '../../src/domain/tokens-to-words.js';

/** What reading raw UTF-8 bytes as latin1 gives (one char per byte). */
function asLatin1(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('latin1');
}

function whisperJson(tokens: { text: string; from: number; to: number; dtw?: number }[]): string {
  return JSON.stringify({
    result: { language: 'hi' },
    transcription: [
      {
        tokens: tokens.map((token) => ({
          text: token.text,
          offsets: { from: token.from, to: token.to },
          p: 0.8,
          t_dtw: token.dtw ?? -1,
        })),
      },
    ],
  });
}

describe('parseWhisperJson', () => {
  it('rebuilds Devanagari split mid-character across tokens (older whisper output)', () => {
    const bytes = new TextEncoder().encode(' नहीं');
    // Token texts hold raw byte fragments; the JSON file as a whole is read as latin1.
    const json = whisperJson([
      { text: '[_BEG_]', from: 0, to: 0 },
      { text: asLatin1(bytes.slice(0, 2)), from: 0, to: 60 },
      { text: asLatin1(bytes.slice(2, 7)), from: 60, to: 120 },
      { text: asLatin1(bytes.slice(7)), from: 120, to: 180 },
    ]);
    const transcript = parseWhisperJson(json, 'auto');
    expect(transcript?.language).toBe('hi');
    expect(tokensToWords(transcript?.tokens ?? []).map((word) => word.text)).toEqual(['नहीं']);
  });

  it('turns DTW centiseconds into ms and leaves -1 out', () => {
    const transcript = parseWhisperJson(
      whisperJson([
        { text: ' Hello', from: 40, to: 440, dtw: 92 },
        { text: ',', from: 440, to: 610 },
      ]),
      'en',
    );
    expect(transcript?.tokens.map((token) => token.dtwMs)).toEqual([920, undefined]);
  });

  it('returns undefined for malformed output', () => {
    expect(parseWhisperJson('not json', 'en')).toBeUndefined();
    expect(parseWhisperJson('{"transcription": 3}', 'en')).toBeUndefined();
  });
});

describe('byteStringToBytes', () => {
  it('keeps latin1 chars as bytes and UTF-8-encodes escaped wide chars', () => {
    expect([...byteStringToBytes('aà')]).toEqual([0x61, 0xe0]);
    expect([...byteStringToBytes('न')]).toEqual([0xe0, 0xa4, 0xa8]);
  });
});

describe('parseVadSegments', () => {
  it('reads real whisper-vad-speech-segments output (centiseconds)', () => {
    const stdout = [
      'Detected 3 speech segments:',
      'Speech segment 0: start = 77.00, end = 2582.00',
      'Speech segment 1: start = 2608.00, end = 4573.00',
      'Speech segment 2: start = 4570.00, end = 4600.50',
    ].join('\n');
    expect(parseVadSegments(stdout)).toEqual([
      { startMs: 770, endMs: 25820 },
      { startMs: 26080, endMs: 46005 },
    ]);
  });

  it('returns nothing when no speech was found', () => {
    expect(parseVadSegments('Detected 0 speech segments:\n')).toEqual([]);
  });
});

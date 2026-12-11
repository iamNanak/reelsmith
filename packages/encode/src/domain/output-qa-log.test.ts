import { describe, expect, it } from 'vitest';
import { FLOOR_DB, parseQaLog } from './output-qa-log.js';

/* Lines as ffmpeg 7–9 print them at `-v info`; the two metadata printers interleave. */
const LOG = [
  '[blackdetect @ 0x6000] black_start:0 black_end:0.48 black_duration:0.48',
  '[Parsed_blackdetect_2 @ 0x6000] black_start:12.04 black_end:12.4 black_duration:0.36',
  '[Parsed_metadata_5 @ 0x7a68] frame:0    pts:0       pts_time:0',
  '[Parsed_metadata_5 @ 0x7a68] lavfi.scd.mafd=0',
  '[silencedetect @ 0x76a4] silence_start: 4.507021',
  '[silencedetect @ 0x76a4] silence_end: 5.365104 | silence_duration: 0.858083',
  '[Parsed_volumedetect_9 @ 0x7b3f] max_volume: -3.2 dB',
  '[Parsed_ametadata_19 @ 0x7b3f] frame:0    pts:211680  pts_time:4.41',
  '[Parsed_metadata_5 @ 0x7a68] frame:1    pts:1       pts_time:0.04',
  '[Parsed_ametadata_19 @ 0x7b3f] lavfi.astats.Overall.Peak_level=-34.010470',
  '[Parsed_metadata_5 @ 0x7a68] lavfi.scd.mafd=0.523',
  '[Parsed_ametadata_19 @ 0x7b3f] frame:1    pts:212160  pts_time:4.42',
  '[Parsed_ametadata_19 @ 0x7b3f] lavfi.astats.Overall.Peak_level=-inf',
];

describe('parseQaLog', () => {
  it('reads black and silent stretches in ms', () => {
    const log = parseQaLog(LOG, 20_000);
    expect(log.black).toEqual([
      { startMs: 0, endMs: 480 },
      { startMs: 12_040, endMs: 12_400 },
    ]);
    expect(log.silent).toEqual([{ startMs: 4507, endMs: 5365 }]);
  });

  it('pairs each value with the time its own filter printed', () => {
    expect(parseQaLog(LOG, 20_000).frameDiffs).toEqual([
      { ms: 0, diff: 0 },
      { ms: 40, diff: 0.523 },
    ]);
  });

  it('reads the source peak and each chunk peak by its first sample (-inf → floor)', () => {
    const log = parseQaLog(LOG, 20_000);
    expect(log.sourcePeakDb).toBe(-3.2);
    expect(log.edgePeaks).toEqual([
      { sample: 211_680, db: -34.01047 },
      { sample: 212_160, db: FLOOR_DB },
    ]);
  });

  it('closes a silence still open at the end with the reel duration', () => {
    const log = parseQaLog(['[silencedetect @ 0x1] silence_start: 8.5'], 10_000);
    expect(log.silent).toEqual([{ startMs: 8500, endMs: 10_000 }]);
  });

  it('gives empty results for a log with nothing detected', () => {
    const log = parseQaLog(['Input #0, mov,mp4', '  Duration: 00:00:15.00, start: 0.000000'], 1);
    expect(log).toEqual({ black: [], silent: [], frameDiffs: [], edgePeaks: [] });
  });

  it('ignores a value line without a time line from the same filter before it', () => {
    const lines = [
      '[Parsed_metadata_5 @ 0x1] frame:0 pts:0 pts_time:1',
      '[Parsed_ametadata_9 @ 0x2] lavfi.astats.Overall.Peak_level=-12',
    ];
    expect(parseQaLog(lines, 1).edgePeaks).toEqual([]);
  });
});

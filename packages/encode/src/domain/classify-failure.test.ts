import { describe, expect, it } from 'vitest';
import { classifyFfmpegFailure } from './classify-failure.js';

/* Fixtures: real ffmpeg 9.1 stderr captured on macOS while writing this classifier. */

/** Writing to a full 2 MB RAM disk. */
const ENOSPC = `[vost#0:0/h264_videotoolbox @ 0x79db07c000] Error submitting a packet to the muxer: No space left on device
[out#0/mp4 @ 0x79db004900] Error muxing a packet
[out#0/mp4 @ 0x79db004900] Task finished with error: No space left on device
[out#0/mp4 @ 0x79db004900] Error writing trailer: No space left on device
[out#0/mp4 @ 0x79db004900] Error closing file: No space left on device`;

/** 50 KB of random bytes named .mp4. */
const INVALID_DATA = `[in#0 @ 0x790d010000] Error opening input: Invalid data found when processing input
Error opening input file garbage.mp4.
Error opening input files: Invalid data found when processing input`;

/** VideoToolbox refusing an 8192×8192 session with -allow_sw 0. */
const VT_SESSION = `[h264_videotoolbox @ 0x7cbf020a80] Cannot create compression session: -12903
[h264_videotoolbox @ 0x7cbf020a80] Try -allow_sw 1. The hardware encoder may be busy, or not supported.
[vost#0:0/h264_videotoolbox @ 0x7cbec48000] [enc:h264_videotoolbox @ 0x7cbec3c0a0] Error while opening encoder - maybe incorrect parameters such as bit_rate, rate, width or height.
[vf#0:0 @ 0x7cbec40000] Error sending frames to consumers: Generic error in an external library
Conversion failed!`;

const MISSING_INPUT = `Error opening input file nope.mov.
Error opening input files: No such file or directory`;

function codeOf(stderrTail: string, kind: 'exit' | 'signal' = 'exit'): string {
  return classifyFfmpegFailure({ kind, stderrTail }).code;
}

describe('classifyFfmpegFailure', () => {
  it('classifies a full disk as DISK_FULL with a hint', () => {
    const error = classifyFfmpegFailure({ kind: 'exit', stderrTail: ENOSPC });
    expect(error.code).toBe('DISK_FULL');
    expect(error.hint).toMatch(/free/i);
  });

  it('classifies unreadable input as INPUT_CORRUPT', () => {
    expect(codeOf(INVALID_DATA)).toBe('INPUT_CORRUPT');
    expect(codeOf('[mov,mp4 @ 0x1] moov atom not found')).toBe('INPUT_CORRUPT');
    expect(codeOf('[in#0/matroska,webm @ 0x1] File ended prematurely')).toBe('INPUT_CORRUPT');
  });

  it('classifies a VideoToolbox session failure as ENCODER_UNAVAILABLE', () => {
    const error = classifyFfmpegFailure({ kind: 'exit', stderrTail: VT_SESSION });
    expect(error.code).toBe('ENCODER_UNAVAILABLE');
    expect(error.message).toContain('-12903');
  });

  it('classifies a missing input as CLIP_NOT_FOUND', () => {
    expect(codeOf(MISSING_INPUT)).toBe('CLIP_NOT_FOUND');
  });

  it('prefers DISK_FULL over the generic errors around it', () => {
    expect(codeOf(`${VT_SESSION}\n${ENOSPC}`)).toBe('DISK_FULL');
  });

  it('maps process-level failures', () => {
    expect(classifyFfmpegFailure({ kind: 'not-found', stderrTail: '' }).code).toBe('TOOL_MISSING');
    expect(classifyFfmpegFailure({ kind: 'not-executable', stderrTail: '' }).code).toBe(
      'TOOL_MISSING',
    );
    expect(classifyFfmpegFailure({ kind: 'aborted', stderrTail: '' }).code).toBe('ABORTED');
  });

  it('falls back to ENCODE_FAILED quoting the last useful stderr line', () => {
    const error = classifyFfmpegFailure({
      kind: 'exit',
      stderrTail: '[x @ 0x1] Something odd happened\nConversion failed!\n',
    });
    expect(error.code).toBe('ENCODE_FAILED');
    expect(error.message).toContain('Something odd happened');
  });

  it('reports a kill signal as ENCODE_FAILED', () => {
    expect(codeOf('', 'signal')).toBe('ENCODE_FAILED');
  });
});

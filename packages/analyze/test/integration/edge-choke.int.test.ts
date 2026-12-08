// ffmpeg's `lut` filter applies the ONNX edge choke exactly as edgeChokeLevel describes it, on
// gray8 and at full range (0 and 255 kept). Guards against ffmpeg builds that treat gray as
// limited range or round differently. Skips without ffmpeg.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  edgeChokeFilter,
  edgeChokeLevel,
  ONNX_EDGE_CHOKE,
  type EdgeChoke,
} from '../../src/domain/edge-choke.js';
import { bin } from './env.js';

const values = Array.from({ length: 256 }, (_, value) => value);

function throughFfmpeg(choke: EdgeChoke): number[] {
  const out = execFileSync(
    bin.ffmpeg ?? 'ffmpeg',
    [
      ...['-v', 'error', '-nostdin', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '256x1'],
      ...['-i', '-', '-vf', `scale=256:1:flags=bilinear,${edgeChokeFilter(choke)}`],
      ...['-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    ],
    { input: Uint8Array.from(values) },
  );
  return [...out];
}

describe.skipIf(bin.ffmpeg === undefined)('edge choke through ffmpeg', () => {
  it.each<EdgeChoke>([ONNX_EDGE_CHOKE, { low: 0, high: 255 }, { low: 32, high: 224 }])(
    'maps every gray value as edgeChokeLevel does (%o)',
    (choke) => {
      expect(throughFfmpeg(choke)).toEqual(values.map((value) => edgeChokeLevel(value, choke)));
    },
  );
});

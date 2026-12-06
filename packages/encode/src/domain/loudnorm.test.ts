import { describe, expect, it } from 'vitest';
import { FilterGraphBuilder } from './filter-graph.js';
import {
  LOUDNESS_TARGET,
  loudnormPass1,
  loudnormPass2,
  parseLoudnorm,
  type LoudnormMeasurement,
} from './loudnorm.js';

const stderr = `
Output #0, null, to 'pipe:':
  Stream #0:0: Audio: pcm_s16le, 48000 Hz, stereo, s16, 1536 kb/s
[Parsed_loudnorm_8 @ 0x74a3039880]
{
\t"input_i" : "-21.77",
\t"input_tp" : "-20.89",
\t"input_lra" : "3.40",
\t"input_thresh" : "-31.77",
\t"output_i" : "-13.97",
\t"output_tp" : "-13.08",
\t"output_lra" : "0.10",
\t"output_thresh" : "-23.97",
\t"normalization_type" : "dynamic",
\t"target_offset" : "-0.03"
}
[out#0/null @ 0x74a3020540] video:0KiB audio:36KiB
`;

const measured: LoudnormMeasurement = {
  inputI: -21.77,
  inputTp: -20.89,
  inputLra: 3.4,
  inputThresh: -31.77,
  targetOffset: -0.03,
};

function render(filters: ReturnType<typeof loudnormPass2>): string {
  return new FilterGraphBuilder().chain({ inputs: ['a'], filters }).build();
}

describe('parseLoudnorm', () => {
  it('reads the JSON block loudnorm prints to stderr', () => {
    expect(parseLoudnorm(stderr)).toEqual({ ok: true, value: measured });
  });

  it('reads -inf for silent input', () => {
    const silent = stderr.replace('"-21.77"', '"-inf"').replace('"-20.89"', '"-inf"');
    const result = parseLoudnorm(silent);
    expect(result.ok && result.value.inputI).toBe(-Infinity);
  });

  it('uses the last block when several are printed', () => {
    const twice = stderr + stderr.replace('"-21.77"', '"-30.00"');
    const result = parseLoudnorm(twice);
    expect(result.ok && result.value.inputI).toBe(-30);
  });

  it('fails with LOUDNESS_UNMEASURED when there is no block', () => {
    const result = parseLoudnorm('Conversion failed!');
    expect(result.ok ? undefined : result.error.code).toBe('LOUDNESS_UNMEASURED');
  });

  it('fails when a number is missing or garbage', () => {
    const result = parseLoudnorm(stderr.replace('"3.40"', '"abc"'));
    expect(result.ok).toBe(false);
  });
});

describe('loudnormPass1', () => {
  it('measures against the reel target and prints JSON', () => {
    expect(render([loudnormPass1()])).toBe('[a]loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json');
  });
});

describe('loudnormPass2', () => {
  it('applies the measured values linearly, back at 48 kHz with clean timestamps', () => {
    expect(render(loudnormPass2(measured))).toBe(
      '[a]loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-21.77:measured_TP=-20.89:' +
        'measured_LRA=3.4:measured_thresh=-31.77:offset=-0.03:linear=true,' +
        'aresample=48000,asetpts=N/SR/TB',
    );
  });

  it('raises the LRA target to the measured range so linear mode stays possible', () => {
    expect(render(loudnormPass2({ ...measured, inputLra: 14.2 }))).toContain('LRA=15:');
  });

  it('leaves silence alone (nothing to normalise)', () => {
    expect(loudnormPass2({ ...measured, inputI: -Infinity })).toEqual([]);
    expect(loudnormPass2({ ...measured, inputI: -75 })).toEqual([]);
  });

  it('targets -14 LUFS with true peak under -1 dBTP', () => {
    expect(LOUDNESS_TARGET.integratedLufs).toBe(-14);
    expect(LOUDNESS_TARGET.truePeakDb).toBeLessThan(-1);
  });
});

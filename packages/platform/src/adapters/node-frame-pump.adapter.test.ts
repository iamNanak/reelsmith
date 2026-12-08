import { describe, expect, it } from 'vitest';
import { pumpExecArgv } from './node-frame-pump.adapter.js';

describe('pumpExecArgv', () => {
  it('drops the host eval flags a worker would otherwise inherit and fail on', () => {
    expect(pumpExecArgv(['--input-type=module', '-e', 'run()'])).toEqual([]);
    expect(pumpExecArgv(['--eval', 'run()', '--print', 'x', '-p', 'y'])).toEqual([]);
    expect(pumpExecArgv(['--enable-source-maps', '--conditions', '@reelsmith/source'])).toEqual([]);
  });

  it('keeps the flags that let the worker run as TypeScript on older Node', () => {
    expect(
      pumpExecArgv(['--experimental-strip-types', '--no-warnings', '--input-type=module']),
    ).toEqual(['--experimental-strip-types']);
    expect(pumpExecArgv(['--experimental-transform-types'])).toEqual([
      '--experimental-transform-types',
    ]);
  });
});

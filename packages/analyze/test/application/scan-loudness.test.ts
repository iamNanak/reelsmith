import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { engineError, err, ok } from '@reelsmith/schema';
import { createMemoryLoudnessStore } from '../../src/adapters/loudness.adapter.js';
import { createLoudnessScanner } from '../../src/application/scan-loudness.js';
import type { LoudnessDecoder } from '../../src/ports/loudness.port.js';

const dir = '/work/a1';

function decoder(db: number[] = [-20, -30]) {
  const inputs: string[] = [];
  const fake: LoudnessDecoder = {
    decode: ({ input }) => {
      inputs.push(input);
      return Promise.resolve(ok(db));
    },
  };
  return { inputs, fake };
}

describe('createLoudnessScanner', () => {
  it('decodes the source and saves loudness.json', async () => {
    const { inputs, fake } = decoder();
    const store = createMemoryLoudnessStore();
    const scan = await createLoudnessScanner({ decoder: fake, store }).scan({
      input: '/clips/talk.mp4',
      dir,
      durationMs: 100,
    });
    expect(scan.ok && scan.value).toEqual({
      version: 1,
      durationMs: 100,
      stepMs: 50,
      db: [-20, -30],
    });
    expect(inputs).toEqual(['/clips/talk.mp4']);
    expect(store.saved.get(dir)?.db).toEqual([-20, -30]);
  });

  it("reads the analysis's own audio.wav when it kept one", async () => {
    const { inputs, fake } = decoder();
    const store = createMemoryLoudnessStore([dir]);
    await createLoudnessScanner({ decoder: fake, store }).scan({
      input: '/clips/talk.mp4',
      dir,
      durationMs: 100,
    });
    expect(inputs).toEqual([join('/work/a1', 'audio.wav')]);
  });

  it('reuses a saved file for the same duration and redoes it for another', async () => {
    const { inputs, fake } = decoder();
    const scanner = createLoudnessScanner({ decoder: fake, store: createMemoryLoudnessStore() });
    await scanner.scan({ input: '/a.mp4', dir, durationMs: 100 });
    await scanner.scan({ input: '/a.mp4', dir, durationMs: 100 });
    expect(inputs).toHaveLength(1);
    await scanner.scan({ input: '/a.mp4', dir, durationMs: 200 });
    expect(inputs).toHaveLength(2);
  });

  it('passes a decode failure on and saves nothing', async () => {
    const store = createMemoryLoudnessStore();
    const failing: LoudnessDecoder = {
      decode: () => Promise.resolve(err(engineError('INPUT_CORRUPT', 'bad audio'))),
    };
    const scan = await createLoudnessScanner({ decoder: failing, store }).scan({
      input: '/a.mp4',
      dir,
      durationMs: 100,
    });
    expect(scan.ok ? 'ok' : scan.error.code).toBe('INPUT_CORRUPT');
    expect(store.saved.size).toBe(0);
  });
});

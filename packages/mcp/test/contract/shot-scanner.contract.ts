import { beforeAll, describe, expect, it } from 'vitest';
import type { ShotScanner } from '../../src/ports/shot-scanner.port.js';
import { SETUP_TIMEOUT_MS } from './timeouts.js';

export interface ShotScannerSubject {
  readonly scanner: ShotScanner;
  readonly clipPath: string;
  readonly analysisId: string;
  readonly durationMs: number;
}

export function shotScannerContract(name: string, setup: () => Promise<ShotScannerSubject>): void {
  describe(`ShotScanner contract: ${name}`, () => {
    let s: ShotScannerSubject;
    beforeAll(async () => {
      s = await setup();
    }, SETUP_TIMEOUT_MS);

    const scan = () =>
      s.scanner.scan({ clipPath: s.clipPath, analysisId: s.analysisId, durationMs: s.durationMs });

    it('covers the clip with back-to-back shots, each with a keyframe inside it', async () => {
      const result = await scan();
      if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
      const shots = result.value;
      expect(shots[0]?.startMs).toBe(0);
      expect(shots.at(-1)?.endMs).toBe(s.durationMs);
      shots.forEach((shot, i) => {
        expect(shot.index).toBe(i);
        if (i > 0) expect(shot.startMs).toBe(shots[i - 1]?.endMs);
        expect(shot.keyframes.length).toBeGreaterThan(0);
        for (const k of shot.keyframes) {
          expect(k.atMs).toBeGreaterThanOrEqual(shot.startMs);
          expect(k.atMs).toBeLessThanOrEqual(shot.endMs);
        }
      });
    });

    it('gives the same shots when asked again', async () => {
      const [a, b] = [await scan(), await scan()];
      expect(b).toEqual(a);
    });
  });
}

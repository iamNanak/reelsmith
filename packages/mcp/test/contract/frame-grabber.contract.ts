import { beforeAll, describe, expect, it } from 'vitest';
import { SETUP_TIMEOUT_MS } from './timeouts.js';
import type { FrameGrabber } from '../../src/ports/frame-grabber.port.js';

export interface FrameGrabberSubject {
  readonly grabber: FrameGrabber;
  /** A video at least 1 s long. */
  readonly videoPath: string;
}

const JPEG_START = [0xff, 0xd8];

export function frameGrabberContract(
  name: string,
  setup: () => Promise<FrameGrabberSubject>,
): void {
  describe(`FrameGrabber contract: ${name}`, () => {
    let s: FrameGrabberSubject;
    // The real set-up analyses a clip; on a loaded machine that takes far longer than 10 s.
    beforeAll(async () => {
      s = await setup();
    }, SETUP_TIMEOUT_MS);

    it('returns one JPEG per requested time, in order', async () => {
      const result = await s.grabber.grab({ path: s.videoPath, atMs: [0, 500], maxSize: 256 });
      if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
      expect(result.value.map((still) => still.atMs)).toEqual([0, 500]);
      for (const still of result.value) {
        expect([...still.jpeg.subarray(0, 2)]).toEqual(JPEG_START);
        expect(still.jpeg.length).toBeLessThanOrEqual(400 * 1024);
      }
    });

    it('a missing file returns CLIP_NOT_FOUND', async () => {
      const result = await s.grabber.grab({
        path: `${s.videoPath}.missing.mp4`,
        atMs: [0],
        maxSize: 256,
      });
      expect(!result.ok && result.error.code).toBe('CLIP_NOT_FOUND');
    });

    it('a cancelled grab returns ABORTED', async () => {
      const controller = new AbortController();
      controller.abort();
      const result = await s.grabber.grab({
        path: s.videoPath,
        atMs: [0],
        maxSize: 256,
        signal: controller.signal,
      });
      expect(!result.ok && result.error.code).toBe('ABORTED');
    });
  });
}

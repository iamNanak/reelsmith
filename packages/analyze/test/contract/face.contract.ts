// Shared behaviour for every FaceTracker.
import { expect, it } from 'vitest';
import type { FaceTracker, FaceTrackRequest } from '../../src/ports/face.port.js';

export function faceTrackerContract(make: () => FaceTracker, req: FaceTrackRequest): void {
  it('returns a face-track status', async () => {
    const result = await make().track(req);
    expect(result.ok).toBe(true);
    if (result.ok) expect(['none', 'ready', 'unavailable']).toContain(result.value);
  });

  it('answers a missing clip with a Result, never a throw', async () => {
    const result = await make().track({ ...req, input: `${req.input}.missing` });
    if (result.ok) expect(['none', 'unavailable']).toContain(result.value);
    else expect(result.error.code).toMatch(/^[A-Z_]+$/);
  });

  it('stops with ABORTED (or an unavailable status) when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await make().track({ ...req, signal: controller.signal });
    if (result.ok) expect(result.value).toBe('unavailable');
    else expect(result.error.code).toBe('ABORTED');
  });
}

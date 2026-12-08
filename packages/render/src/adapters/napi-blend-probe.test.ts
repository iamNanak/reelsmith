import { describe, expect, it } from 'vitest';
import { napiCompositing, napiSelfBlendIsExact } from './napi-blend-probe.js';

/**
 * What the probe found on each build we have run it on (0006 point 7). Arm64 Skia blends a
 * frame's own pixels over its opaque copy without changing a byte; the x64 builds round some
 * of them one step off (CI on ubuntu and Windows, and linux/amd64 in Docker). A platform that
 * starts to disagree fails here, so the speed paths never switch off (or on) unnoticed.
 */
const KNOWN: Readonly<Record<string, boolean>> = {
  'darwin-arm64': true,
  'linux-arm64': true,
  'linux-x64': false,
  'win32-x64': false,
};

const platform = `${process.platform}-${process.arch}`;
const known = KNOWN[platform];

describe('napi self-blend probe', () => {
  it.runIf(known !== undefined)(`finds the blend ${String(known)} on ${platform}`, () => {
    expect(napiSelfBlendIsExact()).toBe(known);
  });

  it('turns band compositing and the speaker skip on or off together, by the probe', () => {
    const exact = napiSelfBlendIsExact();
    expect(napiCompositing()).toEqual({ bands: exact, skipSpeakerOverOwnFootage: exact });
  });

  it('probes once per process', () => {
    expect(napiCompositing()).toBe(napiCompositing());
  });
});

import { describe, expect, it } from 'vitest';
import { createFakeBrollProbe } from '../../src/adapters/fakes/fake-broll-probe.js';

async function probed(path: string) {
  const result = await createFakeBrollProbe().probe({ path, sizeBytes: 1, mtimeMs: 1 });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('fake B-roll probe', () => {
  it.each(['/a.mp4', '/a.MOV', '/a.m4v'])('%s is a 1080p 5 s video at 30 fps', async (path) => {
    expect(await probed(path)).toEqual({
      kind: 'video',
      path,
      width: 1920,
      height: 1080,
      durationMs: 5000,
      fps: { num: 30, den: 1 },
    });
  });

  it('a GIF is an animated 480×480 video of 1 s at 10 fps', async () => {
    expect(await probed('/a.gif')).toEqual({
      kind: 'video',
      path: '/a.gif',
      width: 480,
      height: 480,
      durationMs: 1000,
      fps: { num: 10, den: 1 },
      animated: true,
    });
  });

  it('anything else is a 1080×1920 picture', async () => {
    expect(await probed('/a.jpg')).toEqual({
      kind: 'image',
      path: '/a.jpg',
      width: 1080,
      height: 1920,
    });
  });
});

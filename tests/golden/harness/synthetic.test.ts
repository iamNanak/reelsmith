import { describe, expect, it } from 'vitest';
import { SYNTHETIC_CLIPS, syntheticArgs, type SyntheticClip } from './synthetic.js';

function clip(id: SyntheticClip['id']): SyntheticClip {
  const found = SYNTHETIC_CLIPS.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no synthetic clip ${id}`);
  return found;
}

describe('synthetic clip catalogue', () => {
  it('lists the four clips with unique ids and files', () => {
    const ids = SYNTHETIC_CLIPS.map((entry) => entry.id);

    expect(ids).toEqual(['av-sync', 'speech-silences', 'landscape', 'no-audio']);
    expect(new Set(SYNTHETIC_CLIPS.map((entry) => entry.file)).size).toBe(4);
  });

  it('describes the A/V sync clip as vertical 1080x1920 at 30 fps with a marker every second', () => {
    expect(clip('av-sync')).toMatchObject({
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      markersMs: [500, 1500, 2500, 3500, 4500],
    });
  });

  it('marks only the no-audio clip as silent', () => {
    expect(SYNTHETIC_CLIPS.filter((entry) => !entry.hasAudio).map((entry) => entry.id)).toEqual([
      'no-audio',
    ]);
  });

  it('gives the speech clip silences between its talk spans', () => {
    const { speechMs } = clip('speech-silences');

    expect(speechMs.length).toBeGreaterThanOrEqual(3);
    speechMs.slice(1).forEach((span, i) => {
      expect(span.startMs).toBeGreaterThan(speechMs[i]?.endMs ?? Infinity);
    });
  });
});

describe('syntheticArgs', () => {
  it.each(SYNTHETIC_CLIPS)('builds stable ffmpeg arguments for $id', (entry) => {
    expect(syntheticArgs(entry, '/out/dir')).toMatchSnapshot();
  });

  it('writes to the clip file inside the output folder, overwriting', () => {
    const args = syntheticArgs(clip('landscape'), '/out/dir');

    expect(args.at(-1)).toBe('/out/dir/landscape.mp4');
    expect(args).toContain('-y');
  });

  it('adds no audio input or codec for the silent clip', () => {
    const args = syntheticArgs(clip('no-audio'), '/out');

    expect(args).toContain('-an');
    expect(args.join(' ')).not.toMatch(/aevalsrc|sine=|-c:a/);
  });

  it('strips metadata and uses bit-exact flags so reruns give the same bytes', () => {
    const args = syntheticArgs(clip('av-sync'), '/out');

    expect(args).toEqual(expect.arrayContaining(['-map_metadata', '-1', '-fflags', '+bitexact']));
  });
});

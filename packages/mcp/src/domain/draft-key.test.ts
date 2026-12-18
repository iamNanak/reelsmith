import { buildTimeline, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { exampleAnalysis, examplePlan } from '../../test/fixtures.js';
import { audioKeyText, draftName, videoKeyText } from './draft-key.js';

const analysis = exampleAnalysis();

function videoKey(over: Partial<Parameters<typeof videoKeyText>[0]> = {}): string {
  return videoKeyText({
    plan: examplePlan(),
    canvas: '9:16',
    look: {},
    options: {},
    startMs: 0,
    endMs: 6_000,
    stride: 'auto',
    scale: 0.5,
    engine: '1:100',
    clipSha: 'a'.repeat(64),
    files: { style: 'style-1', shots: 'none', broll: [] },
    ...over,
  });
}

function audioKey(
  plan: EditPlan,
  brollFiles: readonly string[] = [],
  stamps: { sounds?: string; styleFiles?: string } = {},
): string {
  return audioKeyText({
    brollFiles,
    sounds: stamps.sounds ?? 'sounds-1',
    styleFiles: stamps.styleFiles ?? 'style-1',
    segments: buildTimeline(plan, analysis).segments,
    audio: plan.audio,
    broll: plan.broll,
    styleId: plan.style.id,
    voice: undefined,
    engine: '1:100',
    clipSha: 'a'.repeat(64),
  });
}

function withCaptionOverride(plan: EditPlan): EditPlan {
  return { ...plan, captions: { ...plan.captions, overrides: [{ word: 2, text: 'HI' }] } };
}

describe('videoKeyText', () => {
  it('is the same text for the same inputs', () => {
    expect(videoKey()).toBe(videoKey());
  });

  it('changes with the window, scale, stride, engine and a caption edit', () => {
    const base = videoKey();
    expect(videoKey({ startMs: 6_000, endMs: 12_000 })).not.toBe(base);
    expect(videoKey({ scale: 0.25 })).not.toBe(base);
    expect(videoKey({ stride: 1 })).not.toBe(base);
    expect(videoKey({ engine: '1:200' })).not.toBe(base);
    expect(videoKey({ plan: withCaptionOverride(examplePlan()) })).not.toBe(base);
  });

  it('changes with the style files, the shot list and a B-roll file', () => {
    const base = videoKey();
    expect(videoKey({ files: { style: 'style-2', shots: 'none', broll: [] } })).not.toBe(base);
    expect(videoKey({ files: { style: 'style-1', shots: '10:5', broll: [] } })).not.toBe(base);
    expect(
      videoKey({ files: { style: 'style-1', shots: 'none', broll: ['/a.jpg 1:2'] } }),
    ).not.toBe(base);
  });

  it("changes with the music's beat facts, which visuals land on", () => {
    const files = (beats: string) => ({ style: 'style-1', shots: 'none', broll: [], beats });
    const beats = videoKey({ files: files('100:118:60000:1.48') });
    expect(beats).not.toBe(videoKey());
    expect(videoKey({ files: files('100:118:60000:1.07') })).not.toBe(beats);
  });

  it('ignores fields it does not name', () => {
    const extra = { audio: true, planId: 'pl-1' } as unknown as Partial<
      Parameters<typeof videoKeyText>[0]
    >;
    expect(videoKey(extra)).toBe(videoKey());
  });
});

describe('audioKeyText', () => {
  it('ignores a caption edit', () => {
    expect(audioKey(withCaptionOverride(examplePlan()))).toBe(audioKey(examplePlan()));
  });

  it('changes with a B-roll file (its entry sound)', () => {
    expect(audioKey(examplePlan(), ['/a.mp4 1:2'])).not.toBe(audioKey(examplePlan()));
  });

  it('changes with the music, sound and style sound files', () => {
    expect(audioKey(examplePlan(), [], { sounds: 'sounds-2' })).not.toBe(audioKey(examplePlan()));
    expect(audioKey(examplePlan(), [], { styleFiles: 'style-2' })).not.toBe(
      audioKey(examplePlan()),
    );
  });

  it('changes with the music gain', () => {
    const plan = examplePlan();
    const music = plan.audio.music;
    if (music === undefined) throw new Error('the example plan has music');
    const louder = { ...plan, audio: { ...plan.audio, music: { ...music, gainDb: -3 } } };
    expect(audioKey(louder)).not.toBe(audioKey(plan));
  });
});

describe('draftName', () => {
  it('names video and audio drafts from the first 24 hex digits', () => {
    const hex = 'abcdef0123456789'.repeat(4);
    expect(draftName.video(hex)).toBe('v-abcdef0123456789abcdef01.mp4');
    expect(draftName.audio(hex)).toBe('a-abcdef0123456789abcdef01.m4a');
  });
});

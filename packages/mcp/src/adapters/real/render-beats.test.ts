import type { Encode, MusicLibrary, MusicTrack } from '@reelsmith/encode';
import type { Renderer } from '@reelsmith/render';
import { engineError, err, ok, type EditPlan } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { ANALYSIS, plan } from '../../../test/auto-motion-fixture.js';
import { renderWithClips } from '../../container-clips.js';
import { renderBeats } from './render-beats.js';

// 100 bpm from 118 ms: a beat every 600 ms. Only the beat facts matter here.
const track = (id: string, beatStrength?: number) =>
  ({
    id,
    bpm: 100,
    firstBeatMs: 118,
    durationMs: 60_000,
    ...(beatStrength === undefined ? {} : { beatStrength }),
  }) as unknown as MusicTrack;
const library = (tracks: MusicTrack[]): Pick<MusicLibrary, 'list'> => ({
  list: () => ok(tracks.map((t) => ({ track: t, installed: true, path: `/m/${t.id}.m4a` }))),
});
const music = library([track('legend', 1.48), track('lofi', 1.07)]);
const withMusic = (trackId: string): EditPlan => plan({ audio: { music: { id: 'm', trackId } } });

describe('renderBeats', () => {
  it("gives render the music's output beats for a clear beat", () => {
    expect(
      renderBeats(music, { plan: withMusic('legend'), analysis: ANALYSIS }).beatsMs?.slice(0, 2),
    ).toEqual([118, 718]);
  });

  it('gives none without music, with an unclear beat, or with an unreadable catalogue', () => {
    expect(renderBeats(music, { plan: plan(), analysis: ANALYSIS })).toEqual({});
    expect(renderBeats(music, { plan: withMusic('lofi'), analysis: ANALYSIS })).toEqual({});
    const broken = { list: () => err(engineError('MUSIC_INDEX_UNREADABLE', 'bad')) };
    expect(renderBeats(broken, { plan: withMusic('legend'), analysis: ANALYSIS })).toEqual({});
  });
});

describe('renderWithClips', () => {
  it('sends the beats with the render request, and none without music', async () => {
    const asked: Parameters<Renderer['render']>[0][] = [];
    const renderer = {
      render: (req: Parameters<Renderer['render']>[0]) => {
        asked.push(req);
        return Promise.resolve(err(engineError('ABORTED', 'stop')));
      },
    } as unknown as Renderer;
    const encode = {
      openClipFrames: () => ({ close: () => Promise.resolve() }),
    } as unknown as Encode;
    const render = renderWithClips(encode, renderer, { workDir: '/nonexistent', music });
    const base = { analysis: ANALYSIS } as Parameters<Renderer['render']>[0];
    await render({ ...base, plan: withMusic('legend') });
    await render({ ...base, plan: plan() });
    expect(asked[0]?.beatsMs?.slice(0, 2)).toEqual([118, 718]);
    expect(asked[1]).not.toHaveProperty('beatsMs');
  });
});

import { describe, expect, it, vi } from 'vitest';
import { StarveResume } from './draft-resume.js';

function fakeVideo(play: () => Promise<void>) {
  const video = Object.assign(new EventTarget(), {
    paused: false,
    play: vi.fn(play),
    pause: vi.fn(() => {
      video.paused = true;
      video.dispatchEvent(new Event('pause'));
    }),
  });
  return video;
}

const settle = () => new Promise<void>((done) => setTimeout(done, 0));

describe('StarveResume', () => {
  it('resumes once after its own pause', () => {
    const video = fakeVideo(() => Promise.resolve());
    const resume = new StarveResume(video as unknown as HTMLVideoElement);
    resume.pause();
    resume.resume();
    resume.resume();
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it("the viewer's play cancels the resume", () => {
    const video = fakeVideo(() => Promise.resolve());
    const resume = new StarveResume(video as unknown as HTMLVideoElement);
    resume.pause();
    video.dispatchEvent(new Event('play'));
    resume.resume();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('a refused play does not swallow the next viewer play', async () => {
    const video = fakeVideo(() => Promise.reject(new Error('NotAllowedError')));
    const resume = new StarveResume(video as unknown as HTMLVideoElement);
    resume.pause();
    resume.resume(); // refused: no 'play' event comes
    await settle();
    video.paused = false;
    resume.pause(); // starved again
    video.dispatchEvent(new Event('play')); // the viewer presses play
    resume.resume();
    expect(video.play).toHaveBeenCalledTimes(1);
  });
});

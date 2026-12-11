// The one pause the draft controller makes itself: the video ran out of draft, so it is paused
// and played again when the missing window lands. A play or pause the viewer makes in between
// cancels that resume (they chose; we do not override them).
import { on } from '../ui/dom.js';

export class StarveResume {
  private waiting = false;
  /** play/pause events still to come from our own calls. */
  private ours = { play: 0, pause: 0 };

  constructor(private readonly video: HTMLVideoElement) {
    on(video, 'pause', () => {
      this.seen('pause');
    });
    on(video, 'play', () => {
      this.seen('play');
    });
  }

  /** Pauses a playing video and remembers to play it when the data is there. */
  pause(): void {
    if (this.video.paused) return;
    this.ours.pause += 1;
    this.waiting = true;
    this.video.pause();
  }

  /** Plays again if we paused it and the viewer has not touched it since. */
  resume(): void {
    if (!this.waiting) return;
    this.waiting = false;
    this.ours.play += 1;
    // A refused play (autoplay policy, a newer pause) fires no 'play': do not wait for it.
    void this.video.play().catch(() => {
      if (this.ours.play > 0) this.ours.play -= 1;
    });
  }

  cancel(): void {
    this.waiting = false;
  }

  private seen(type: 'play' | 'pause'): void {
    if (this.ours[type] > 0) this.ours[type] -= 1;
    else this.waiting = false;
  }
}

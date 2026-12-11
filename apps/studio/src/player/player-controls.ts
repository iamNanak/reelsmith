// The transport under the preview: to start, frame step, play/pause, scrub and time readout.
import { formatTimecode } from '../timeline/scale.js';
import { h, on } from '../ui/dom.js';
import { icon, iconButton } from '../ui/icons.js';

function scrubber(video: HTMLVideoElement): HTMLInputElement {
  const scrub = h('input', {
    class: 'scrub',
    type: 'range',
    min: 0,
    max: 1000,
    step: 1,
    value: 0,
    'aria-label': 'Scrub the render',
  });
  on(scrub, 'input', () => {
    if (Number.isFinite(video.duration))
      video.currentTime = (Number(scrub.value) / 1000) * video.duration;
  });
  return scrub;
}

function stepButtons(req: { video: HTMLVideoElement; stepFrames: (n: number) => void }) {
  const toStart = () => {
    req.video.currentTime = 0;
  };
  return {
    start: iconButton({ icon: 'start', label: 'To start', onClick: toStart }),
    prev: iconButton({
      icon: 'prev',
      label: 'Previous frame',
      shortcut: '←',
      onClick: () => {
        req.stepFrames(-1);
      },
    }),
    next: iconButton({
      icon: 'next',
      label: 'Next frame',
      shortcut: '→',
      onClick: () => {
        req.stepFrames(1);
      },
    }),
  };
}

export function buildControls(req: {
  video: HTMLVideoElement;
  stepFrames: (n: number) => void;
  /** Placed after the time readout (the Draft / Final / Raw switch). */
  extra?: HTMLElement | undefined;
}) {
  const { video } = req;
  const play = iconButton({
    icon: 'play',
    label: 'Play',
    shortcut: 'Space',
    onClick: () => {
      if (video.paused) void video.play().catch(() => undefined);
      else video.pause();
    },
  });
  const readout = h('span', { class: 'timecode', 'aria-live': 'off' });
  const scrub = scrubber(video);
  const update = (): void => {
    const total = Number.isFinite(video.duration) ? video.duration * 1000 : 0;
    readout.textContent = `${formatTimecode(video.currentTime * 1000)} / ${formatTimecode(total)}`;
    if (total > 0 && document.activeElement !== scrub) {
      scrub.value = String(Math.round((video.currentTime * 1_000_000) / total));
    }
    play.replaceChildren(icon(video.paused ? 'play' : 'pause'));
    play.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
  };
  const steps = stepButtons(req);
  const element = h('div', { class: 'player-controls' }, [
    steps.start,
    steps.prev,
    play,
    steps.next,
    scrub,
    readout,
    req.extra,
  ]);
  return { element, update, play };
}

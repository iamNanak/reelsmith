// The drop zone on the empty card: drop a video (or click to pick one) and it opens like a path.
import { h } from './ui/dom.js';

const VIDEO_NAME = /\.(mov|mp4|m4v|webm|mkv|avi)$/i;

interface Named {
  readonly name: string;
  readonly type: string;
}

/** The first video among dropped files, or the message to show when there is none. */
export function pickDroppedVideo<F extends Named>(
  files: readonly F[],
): { file: F } | { message: string } {
  if (files.length === 0) return { message: 'Drop a video file, not a link or text.' };
  const file = files.find((f) => f.type.startsWith('video/') || VIDEO_NAME.test(f.name));
  if (file === undefined) return { message: 'That is not a video. Drop a .mov, .mp4 or .webm.' };
  return { file };
}

export interface OpenDropHooks {
  readonly openFile: (file: File) => void;
  readonly toast: (text: string) => void;
}

/** Highlights the zone while a drag is over it and hands dropped files to `take`. */
function onDrop(zone: HTMLElement, take: (files: readonly File[]) => void): void {
  // Counts nested enter/leave pairs so the highlight doesn't flicker over the children.
  let depth = 0;
  zone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    depth += 1;
    zone.classList.add('over');
  });
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer !== null) e.dataTransfer.dropEffect = 'copy';
  });
  zone.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) zone.classList.remove('over');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    zone.classList.remove('over');
    take([...(e.dataTransfer?.files ?? [])]);
  });
}

/** Opens the file chooser on click, Enter or Space. */
function onChoose(
  zone: HTMLElement,
  picker: HTMLInputElement,
  take: (files: readonly File[]) => void,
): void {
  zone.addEventListener('click', () => {
    picker.click();
  });
  zone.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    picker.click();
  });
  picker.addEventListener('change', () => {
    take([...(picker.files ?? [])]);
    picker.value = '';
  });
}

export function openDropZone(hooks: OpenDropHooks): HTMLElement {
  const picker = h('input', {
    type: 'file',
    accept: 'video/*,.mov,.mp4,.m4v,.webm,.mkv',
    hidden: true,
    'aria-hidden': 'true',
    tabindex: -1,
  });
  const zone = h(
    'div',
    {
      class: 'drop-zone open-drop',
      role: 'button',
      tabindex: 0,
      'aria-label': 'Drop a video here, or choose one',
    },
    [
      h('p', { class: 'drop-title', text: 'Drop a video here' }),
      h('p', { class: 'muted drop-hint', text: 'or click to choose one · .mov, .mp4, .webm' }),
      picker,
    ],
  );
  const take = (files: readonly File[]) => {
    const picked = pickDroppedVideo(files);
    if ('file' in picked) hooks.openFile(picked.file);
    else hooks.toast(picked.message);
  };
  onDrop(zone, take);
  onChoose(zone, picker, take);
  return zone;
}

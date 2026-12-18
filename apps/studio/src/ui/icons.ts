// Lucide (ISC) SVG icons and icon buttons with an aria-label, a tooltip and press feedback.
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  AudioWaveform,
  Ban,
  Blocks,
  Check,
  CircleAlert,
  Bot,
  Captions,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Crop,
  Download,
  Film,
  FolderOpen,
  History,
  Image,
  Images,
  LayoutTemplate,
  Link,
  ListChecks,
  MessageSquarePlus,
  Moon,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Stamp,
  Sun,
  Star,
  Trash2,
  Type,
  Undo2,
  Video,
  WandSparkles,
  X,
  ZoomIn,
  ZoomOut,
  createElement,
  type IconNode,
} from 'lucide';
import { h } from './dom.js';
import { pressFeedback } from './motion.js';

const ICONS = {
  sun: Sun,
  moon: Moon,
  alert: CircleAlert,
  up: ArrowUp,
  down: ArrowDown,
  producer: Bot,
  versions: History,
  link: Link,
  comment: MessageSquarePlus,
  brand: Stamp,
  audio: AudioLines,
  captions: Captions,
  prev: ChevronLeft,
  next: ChevronRight,
  render: Clapperboard,
  canvas: Crop,
  download: Download,
  open: FolderOpen,
  image: Image,
  visuals: LayoutTemplate,
  problems: ListChecks,
  music: Music,
  grade: Palette,
  pause: Pause,
  play: Play,
  plus: Plus,
  redo: Redo2,
  cut: Scissors,
  start: SkipBack,
  end: SkipForward,
  sparkle: Sparkles,
  star: Star,
  trash: Trash2,
  text: Type,
  undo: Undo2,
  camera: Video,
  close: X,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  clips: Film,
  broll: Images,
  wave: AudioWaveform,
  skip: Ban,
  check: Check,
  search: Search,
  stop: Square,
  wand: WandSparkles,
  skills: Blocks,
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 18): SVGElement {
  const node = createElement(ICONS[name], { width: size, height: size, 'stroke-width': 1.75 });
  node.setAttribute('aria-hidden', 'true');
  return node;
}

export interface IconButtonOptions {
  readonly icon: IconName;
  readonly label: string;
  readonly shortcut?: string;
  readonly onClick: () => void;
  readonly className?: string;
  readonly text?: string;
}

/** Every icon button has an aria-label and a tooltip (data-tip, drawn by CSS). */
export function iconButton(opts: IconButtonOptions): HTMLButtonElement {
  const tip = opts.shortcut === undefined ? opts.label : `${opts.label} (${opts.shortcut})`;
  const button = h(
    'button',
    {
      type: 'button',
      class: `icon-btn ${opts.className ?? ''}`,
      'aria-label': opts.label,
      'data-tip': tip,
    },
    [icon(opts.icon), opts.text === undefined ? null : h('span', { text: opts.text })],
  );
  button.addEventListener('click', opts.onClick);
  pressFeedback(button);
  return button;
}

export function textButton(label: string, onClick: () => void, variant = ''): HTMLButtonElement {
  const button = h('button', { type: 'button', class: `btn ${variant}`, text: label });
  button.addEventListener('click', onClick);
  pressFeedback(button);
  return button;
}

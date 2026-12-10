import type { Canvas } from '@reelsmith/schema';
import { motionTiming } from '@reelsmith/viz';

export interface BrollMotionValues {
  readonly opacity: number;
  readonly xPct: number;
  readonly yPct: number;
  readonly scale: number;
}

export interface BrollTransition {
  readonly label: string;
  readonly durationMs: number;
  readonly minMs: number;
  readonly easing: readonly [number, number, number, number];
  readonly from: BrollMotionValues;
  readonly to: BrollMotionValues;
  /** An SFX id from the encode asset index, or 'none'. */
  readonly sound: string;
  readonly leadMs: number;
  readonly gainDb: number;
}

export interface BrollCardLook {
  /** Design px per canvas; '9:16' is required. */
  readonly boxes: Readonly<Partial<Record<Canvas, { widthPx: number; heightPx: number }>>>;
  readonly radiusPx: number;
  readonly frame: { readonly color: string; readonly widthPx: number };
  readonly dimOpacity: number;
}

export interface BrollOverlayLook {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly marginPx: number;
  readonly radiusPx: number;
  readonly align: 'left' | 'right';
}

export interface BrollFitLook {
  readonly blurPx: number;
  readonly darken: number;
}

export interface BrollStyle {
  readonly defaultTransition: string;
  readonly transitions: Readonly<Record<string, BrollTransition>>;
  readonly card: BrollCardLook;
  readonly overlay: BrollOverlayLook;
  readonly fit: BrollFitLook;
  readonly guide?: string;
}

export const IDENTITY: BrollMotionValues = { opacity: 1, xPct: 0, yPct: 0, scale: 1 };
const NONE: BrollTransition = {
  label: 'None',
  durationMs: 0,
  minMs: 0,
  easing: [0, 0, 1, 1],
  from: IDENTITY,
  to: IDENTITY,
  sound: 'none',
  leadMs: 0,
  gainDb: -8,
};

const FADE = motionTiming('broll-entrance');

/** The neutral built-in look for a style without broll.json; its fade is the shared motion table's. */
export const BROLL_STYLE_DEFAULTS: BrollStyle = {
  defaultTransition: 'fade',
  transitions: {
    none: NONE,
    fade: {
      ...NONE,
      label: 'Fade',
      durationMs: FADE.inMs,
      minMs: FADE.minMs,
      easing: FADE.enter.points,
      from: { ...IDENTITY, opacity: 0 },
    },
  },
  card: {
    boxes: { '9:16': { widthPx: 864, heightPx: 1080 } },
    radiusPx: 32,
    frame: { color: '#FFFFFF', widthPx: 6 },
    dimOpacity: 0.5,
  },
  overlay: { widthPx: 400, heightPx: 400, marginPx: 48, radiusPx: 24, align: 'right' },
  fit: { blurPx: 40, darken: 0.3 },
};

export const BROLL_CANVASES: readonly Canvas[] = ['9:16', '16:9', '1:1', '4:5', '4:3'];

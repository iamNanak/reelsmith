// Ported from 0xpratzyy/subtle (scripts/legibility.py, busyness, boost_for, measure_page), MIT licence.
// Copyright (c) 2026 Refs (refs.video). Modified by Reelsmith.
import type { Rect } from './geometry.js';

/** RGBA pixels, row by row (an output-sized footage frame). */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** What is behind a caption: how well its ink reads there, and how much help it needs. */
export interface Backdrop {
  /** WCAG contrast of the ink against the hardest quarter of the background, 1–21. */
  readonly contrast: number;
  /** How much edge and texture is behind the text, 0–1. */
  readonly busy: number;
  /** How much help the text needs, 0 (reads fine) to 1 (nearly vanishes). */
  readonly boost: number;
}

/** Samples are taken on a grid this many cells wide across the frame (subtle's 360 px). */
const GRID_WIDTH = 360;
/** WCAG AA for normal text, on a calm background. */
const CLEAN_TARGET = 4.5;
/** A very busy background asks for up to this much more contrast. */
const BUSY_EXTRA = 6;

const LINEAR = Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** WCAG 2 relative luminance of an sRGB colour (0–255 channels). */
export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * (LINEAR[r] ?? 0) + 0.7152 * (LINEAR[g] ?? 0) + 0.0722 * (LINEAR[b] ?? 0);
}

export function contrastRatio(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Luminance on a grid over `rect`, rows of `cols`. */
function sampleGrid(frame: Pixels, rect: Rect) {
  const step = Math.max(1, Math.round(frame.width / GRID_WIDTH));
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(frame.width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(frame.height, Math.ceil(rect.y + rect.height));
  const values: number[] = [];
  let cols = 0;
  for (let y = y0; y < y1; y += step) {
    cols = 0;
    for (let x = x0; x < x1; x += step) {
      const at = (y * frame.width + x) * 4;
      const { data } = frame;
      values.push(luminance(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0));
      cols += 1;
    }
  }
  return { values, cols };
}

/** Mean gradient (edges, texture; robust to grain) and spread → 0–1. */
function busyness(values: readonly number[], cols: number): number {
  const rows = cols === 0 ? 0 : values.length / cols;
  if (rows < 3 || cols < 3) return 0;
  let sum = 0;
  for (let y = 0; y < rows - 1; y += 1) {
    for (let x = 0; x < cols - 1; x += 1) {
      const here = values[y * cols + x] ?? 0;
      const dx = (values[y * cols + x + 1] ?? 0) - here;
      const dy = (values[(y + 1) * cols + x] ?? 0) - here;
      sum += Math.hypot(dx, dy);
    }
  }
  const grad = sum / ((rows - 1) * (cols - 1));
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
  const spread = Math.sqrt(variance);
  return Math.min(1, 0.6 * Math.min(1, grad / 0.05) + 0.4 * Math.min(1, spread / 0.25));
}

function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}

/**
 * How much help text needs: the target contrast rises with busyness (4.5:1 calm, up to 10.5:1
 * very busy); the boost is how far the measured contrast falls short, reaching 1 at 1.2:1.
 */
export function boostFor(contrast: number, busy: number): number {
  const target = CLEAN_TARGET + BUSY_EXTRA * Math.min(1, Math.max(0, busy));
  const deficit = (target - contrast) / (target - 1.2);
  return Math.min(1, Math.max(0, deficit)) ** 0.85;
}

/**
 * Measures the footage under `rect` (frame pixels) against the ink's luminance: light ink is
 * judged on the brighter quarter of the background, dark ink on the darker quarter.
 */
export function measureBackdrop(frame: Pixels, rect: Rect, inkLuminance: number): Backdrop {
  const { values, cols } = sampleGrid(frame, rect);
  if (values.length === 0) return { contrast: 21, busy: 0, boost: 0 };
  const busy = busyness(values, cols);
  const background = percentile(values, inkLuminance > 0.3 ? 0.75 : 0.25);
  const contrast = contrastRatio(inkLuminance, background);
  return { contrast, busy, boost: boostFor(contrast, busy) };
}

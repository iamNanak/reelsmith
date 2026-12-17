/*
 * Platform UI fractions from kajisho5/ffmpeg-skill, references/gotchas.md (platform safe zones).
 * Copyright (c) 2026 kajisho5. Licensed under the MIT License:
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
 * BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Modified by Reelsmith: checked against our caption band and visuals in plan_edit, as warnings.
 */
import { canvasSize, type Canvas, type PlanIssue } from '@reelsmith/schema';
import { warn } from './limit-kit.js';

/** What each vertical app covers with its own UI, as shares of the frame. */
export interface PlatformZone {
  readonly name: string;
  readonly top: number;
  readonly bottom: number;
  readonly right: number;
}

export const PLATFORM_ZONES: readonly PlatformZone[] = [
  { name: 'TikTok', top: 0.125, bottom: 0.22, right: 0.17 },
  { name: 'Instagram Reels', top: 0.13, bottom: 0.22, right: 0.17 },
  { name: 'YouTube Shorts', top: 0.15, bottom: 0.22, right: 0.15 },
];

/** The most any app covers at the top and on the right: what a visual on 9:16 keeps clear of. */
export function appUiMargins(): { top: number; right: number } {
  return {
    top: Math.max(...PLATFORM_ZONES.map((zone) => zone.top)),
    right: Math.max(...PLATFORM_ZONES.map((zone) => zone.right)),
  };
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where captions can sit, per canvas checked; only 9:16 has app UI on top of it. */
export function safeZoneIssues(boxes: ReadonlyMap<Canvas, Box>): PlanIssue[] {
  const box = boxes.get('9:16');
  if (box === undefined) return [];
  const { width, height } = canvasSize('9:16');
  const hits = PLATFORM_ZONES.flatMap((zone) => {
    const edges = [
      box.y < zone.top * height ? 'the top bar' : undefined,
      box.y + box.height > (1 - zone.bottom) * height
        ? 'the description and sound line'
        : undefined,
      box.x + box.width > (1 - zone.right) * width ? 'the like and share column' : undefined,
    ].filter((edge) => edge !== undefined);
    return edges.length === 0 ? [] : [`${zone.name} (${edges.join(', ')})`];
  });
  if (hits.length === 0) return [];
  const lowest = Math.min(...PLATFORM_ZONES.map((zone) => Math.floor((1 - zone.bottom) * height)));
  return [
    warn(
      { code: 'CAPTIONS_UNDER_APP_UI', path: 'captions.tweaks.bottomY' },
      `The caption band (y ${String(Math.round(box.y))}–${String(Math.round(box.y + box.height))} of ${String(height)}) reaches under the app's own UI on ${hits.join('; ')}.`,
      `Set captions.tweaks.bottomY to ${String(lowest)} or less to clear every app, or ignore this if the reel is not for these apps.`,
    ),
  ];
}

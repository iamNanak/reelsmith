import { bleedBox } from '../../domain/bleed.js';
import type { DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { captionItems } from '../photo/photo.template.js';
import { VideoSlots, type VideoData } from './slots.schema.js';

/** The clip plays at its own speed, muted, from `startMs`, cropped to fill the box. */
function frame(data: VideoData, ctx: FrameContext): DisplayItem[] {
  const clip: DisplayItem = {
    kind: 'image',
    ref: data.video,
    ...bleedBox(ctx.layout, ctx.size),
    cover: { zoom: 1, x: 0.5, y: 0.5 },
    frameMs: (data.startMs ?? 0) + Math.max(0, ctx.motion.localMs),
  };
  return data.caption === undefined ? [clip] : [clip, ...captionItems(data.caption, ctx)];
}

export const videoTemplate = defineTemplate<VideoData>({
  id: 'video',
  summary:
    'Video B-roll: a short muted clip from the user’s own folder filling the frame (full-screen) or the top half above the speaker (split), played from startMs. Needs data.video, a clip path from find_broll; optional startMs and caption.',
  layouts: ['full-screen', 'split'],
  slots: VideoSlots,
  example: { video: '/clips/street.mp4', startMs: 1200 },
  frame,
});

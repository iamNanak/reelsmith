import { bleedBox } from '../../domain/bleed.js';
import type { Box } from '../../domain/safe-area.js';
import type { DisplayImage, DisplayItem } from '../../domain/display-list.js';
import { defineTemplate, type FrameContext } from '../../domain/template.js';
import { captionItems } from '../photo/photo.template.js';
import { VideoSlots, type VideoData } from './slots.schema.js';

const WHITE = '#ffffff';

/** Cropping top and bottom bands is a uniform zoom placed so the kept band fills the box. */
function cover(crop: VideoData['crop']): NonNullable<DisplayImage['cover']> {
  const top = crop?.top ?? 0;
  const bottom = crop?.bottom ?? 0;
  const cut = top + bottom;
  return { zoom: 1 / (1 - cut), x: 0.5, y: cut === 0 ? 0.5 : top / cut };
}

/** A 4:3 window as wide as the box, centred in it. */
function fourByThree(bleed: Box): Box {
  const height = Math.round((bleed.width * 3) / 4);
  return {
    x: bleed.x,
    y: bleed.y + Math.round((bleed.height - height) / 2),
    width: bleed.width,
    height,
  };
}

/** The clip plays at its own speed, muted, from `startMs`, cropped to fill the box. */
function frame(data: VideoData, ctx: FrameContext): DisplayItem[] {
  const bleed = bleedBox(ctx.layout, ctx.size);
  const box = data.onWhite === true ? fourByThree(bleed) : bleed;
  const clip: DisplayItem = {
    kind: 'image',
    ref: data.video,
    ...box,
    cover: cover(data.crop),
    frameMs: (data.startMs ?? 0) + Math.max(0, ctx.motion.localMs),
  };
  const ground: DisplayItem[] =
    data.onWhite === true ? [{ kind: 'rect', ...bleed, fill: WHITE }] : [];
  const items = [...ground, clip];
  return data.caption === undefined ? items : [...items, ...captionItems(data.caption, ctx)];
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

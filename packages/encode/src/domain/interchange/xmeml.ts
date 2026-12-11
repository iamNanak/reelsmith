/*
 * Ported from MakeMyClip/editor src/timeline/interchange-xmeml.ts (MIT, Copyright (c) 2026
 * MakeMyClip; full notice in ./LICENSE). Modified for Reelsmith: one source clip cut into kept
 * spans on video track 1 with its linked stereo sound, the graphics overlay on video track 2,
 * cover-fit scale; no transitions, generators or caption files (export_project writes the SRT).
 */
import { fileName, fileUrlPath, mediaName, tag, type EditorRate } from './interchange-time.js';
import type { LaidSpan, ProjectLayout } from './project-layout.js';

const SOURCE_FILE = 'file-1';
const OVERLAY_FILE = 'file-2';

function rateXml(rate: EditorRate): string {
  return `<rate>${tag('timebase', rate.timebase)}${tag('ntsc', rate.ntsc ? 'TRUE' : 'FALSE')}</rate>`;
}

function sampleXml(size: { width: number; height: number }, rate: EditorRate): string {
  return (
    `<samplecharacteristics>${rateXml(rate)}${tag('width', size.width)}${tag('height', size.height)}` +
    `${tag('anamorphic', 'FALSE')}${tag('pixelaspectratio', 'square')}${tag('fielddominance', 'none')}</samplecharacteristics>`
  );
}

/** A file's full definition the first time it appears, a reference after. */
function fileXml(file: {
  id: string;
  path: string;
  frames: number;
  size: { width: number; height: number };
  audio: boolean;
  rate: EditorRate;
  defined: Set<string>;
}): string {
  if (file.defined.has(file.id)) return `<file id="${file.id}"/>`;
  file.defined.add(file.id);
  const audio = file.audio
    ? `<audio><samplecharacteristics>${tag('depth', 16)}${tag('samplerate', 48000)}</samplecharacteristics>${tag('channelcount', 2)}</audio>`
    : '';
  return (
    `<file id="${file.id}">` +
    tag('name', fileName(file.path)) +
    tag('pathurl', `file://localhost${fileUrlPath(file.path)}`) +
    rateXml(file.rate) +
    tag('duration', file.frames) +
    `<media><video>${sampleXml(file.size, file.rate)}</video>${audio}</media>` +
    '</file>'
  );
}

/** Premiere places a clip at 100%; scaled to cover the canvas, as the reel's crop does. */
function coverScale(layout: ProjectLayout): string {
  const { width, height } = layout.source;
  if (width === layout.size.width && height === layout.size.height) return '';
  const cover = Math.max(layout.size.width / width, layout.size.height / height);
  const scale = Math.round(cover * 1e6) / 1e4;
  return (
    `<filter><effect>${tag('name', 'Basic Motion')}${tag('effectid', 'basic')}${tag('effectcategory', 'motion')}` +
    `${tag('effecttype', 'motion')}${tag('mediatype', 'video')}<parameter authoringApp="PremierePro">` +
    `${tag('parameterid', 'scale')}${tag('name', 'Scale')}${tag('valuemin', 0)}${tag('valuemax', 1000)}` +
    `${tag('value', scale)}</parameter></effect></filter>`
  );
}

/** Track 0 is the picture; 1 and 2 the source's left and right sound. */
function clipId(index: number, track: number): string {
  return `clipitem-${String(index + 1)}-${String(track)}`;
}

function linksXml(index: number, tracks: readonly number[]): string {
  return tracks
    .map(
      (track) =>
        '<link>' +
        tag('linkclipref', clipId(index, track)) +
        tag('mediatype', track === 0 ? 'video' : 'audio') +
        tag('trackindex', Math.max(1, track)) +
        tag('clipindex', index + 1) +
        (track === 0 ? '' : tag('groupindex', 1)) +
        '</link>',
    )
    .join('');
}

interface TrackContext {
  readonly layout: ProjectLayout;
  readonly defined: Set<string>;
  readonly tracks: readonly number[];
}

function spanClip(at: { span: LaidSpan; index: number; track: number }, ctx: TrackContext): string {
  const { span, index, track } = at;
  const { layout } = ctx;
  const { rate, source } = layout;
  const file = { id: SOURCE_FILE, path: source.path, frames: layout.sourceFrames, size: source };
  const extra =
    track === 0
      ? coverScale(layout)
      : `<sourcetrack>${tag('mediatype', 'audio')}${tag('trackindex', track)}</sourcetrack>`;
  return (
    `<clipitem id="${clipId(index, track)}">` +
    tag('name', mediaName(source.path)) +
    tag('enabled', 'TRUE') +
    tag('duration', layout.sourceFrames) +
    rateXml(rate) +
    tag('start', span.offset) +
    tag('end', span.offset + span.duration) +
    tag('in', span.sourceIn) +
    tag('out', span.sourceIn + span.duration) +
    fileXml({ ...file, audio: source.hasAudio, rate, defined: ctx.defined }) +
    extra +
    (ctx.tracks.length > 1 ? linksXml(index, ctx.tracks) : '') +
    '</clipitem>'
  );
}

function overlayTrack(ctx: TrackContext): string {
  const { layout } = ctx;
  const { overlay, rate, duration } = layout;
  if (overlay === undefined) return '';
  const file = { id: OVERLAY_FILE, path: overlay.path, frames: duration, size: layout.size };
  return (
    '<track><clipitem id="clipitem-overlay">' +
    tag('name', mediaName(overlay.path)) +
    tag('enabled', 'TRUE') +
    tag('duration', duration) +
    rateXml(rate) +
    `${tag('start', 0)}${tag('end', duration)}${tag('in', 0)}${tag('out', duration)}` +
    fileXml({ ...file, audio: false, rate, defined: ctx.defined }) +
    '</clipitem></track>'
  );
}

function sourceTrack(track: number, ctx: TrackContext): string {
  const clips = ctx.layout.spans.map((span, index) => spanClip({ span, index, track }, ctx));
  return `<track>${clips.join('')}</track>`;
}

/**
 * The cut as Final Cut Pro 7 XML (`xmeml` 4), which Premiere Pro imports (File → Import) and
 * DaVinci Resolve reads too: the kept spans on video track 1, linked to their sound on two
 * audio tracks, and the overlay on video track 2.
 */
export function writeXmeml(layout: ProjectLayout): string {
  const { rate } = layout;
  const tracks = layout.source.hasAudio ? [0, 1, 2] : [0];
  // Video first, so the source's full <file> comes before the audio tracks' references.
  const ctx: TrackContext = { layout, defined: new Set(), tracks };
  const video = sourceTrack(0, ctx) + overlayTrack(ctx);
  const audio = tracks.slice(1).map((track) => sourceTrack(track, ctx));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xmeml>',
    '<xmeml version="4">',
    '<sequence id="sequence-1">',
    tag('name', layout.name),
    tag('duration', layout.duration),
    rateXml(rate),
    `<timecode>${rateXml(rate)}${tag('string', '00:00:00:00')}${tag('frame', 0)}${tag('displayformat', 'NDF')}</timecode>`,
    '<media>',
    `<video><format>${sampleXml(layout.size, rate)}</format>${video}</video>`,
    `<audio>${tag('numOutputChannels', 2)}<format><samplecharacteristics>${tag('depth', 16)}${tag('samplerate', 48000)}</samplecharacteristics></format>${audio.join('')}</audio>`,
    '</media>',
    '</sequence>',
    '</xmeml>',
    '',
  ].join('\n');
}

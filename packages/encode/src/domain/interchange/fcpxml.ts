/*
 * Ported from MakeMyClip/editor src/timeline/interchange-fcpxml.ts (MIT, Copyright (c) 2026
 * MakeMyClip; full notice in ./LICENSE). Modified for Reelsmith: one source clip cut into kept
 * spans, the graphics overlay connected on lane 1 and the captions as disabled Basic Titles on
 * lane 2; no transitions, fades, solids or volume.
 */
import {
  attrs,
  escapeXml,
  fileUrl,
  frameTimeText,
  mediaName,
  type EditorRate,
} from './interchange-time.js';
import type { LaidCaption, LaidSpan, ProjectLayout } from './project-layout.js';

const VERSION = '1.10';
const BASIC_TITLE_UID =
  '.../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti';
const TITLE_POSITION_KEY = '9999/999166631/999166633/1/100/101';
/** Local start Final Cut gives generated clips (titles). */
const GENERATOR_START = '3600s';

const IDS = {
  sequence: 'r1',
  sourceFormat: 'r2',
  source: 'r3',
  overlay: 'r4',
  title: 'r5',
} as const;

function formatXml(id: string, size: { width: number; height: number }, rate: EditorRate) {
  const frameDuration = frameTimeText(1, rate);
  return `<format${attrs({ id, frameDuration, width: size.width, height: size.height })}/>`;
}

function assetXml(asset: {
  id: string;
  path: string;
  frames: number;
  format: string;
  audio: boolean;
  rate: EditorRate;
}): string {
  const head = attrs({
    id: asset.id,
    name: mediaName(asset.path),
    start: '0s',
    duration: frameTimeText(asset.frames, asset.rate),
    hasVideo: 1,
    format: asset.format,
    hasAudio: asset.audio ? 1 : 0,
    audioSources: asset.audio ? 1 : undefined,
    audioChannels: asset.audio ? 2 : undefined,
  });
  const rep = `<media-rep${attrs({ kind: 'original-media', src: fileUrl(asset.path) })}/>`;
  return `<asset${head}>${rep}</asset>`;
}

function resources(layout: ProjectLayout): string[] {
  const { rate, source, overlay } = layout;
  const list = [
    formatXml(IDS.sequence, layout.size, rate),
    formatXml(IDS.sourceFormat, source, rate),
    assetXml({
      ...{ id: IDS.source, path: source.path, frames: layout.sourceFrames },
      ...{ format: IDS.sourceFormat, audio: source.hasAudio, rate },
    }),
  ];
  if (overlay !== undefined) {
    const frames = layout.duration;
    const asset = { id: IDS.overlay, path: overlay.path, frames, format: IDS.sequence, rate };
    list.push(assetXml({ ...asset, audio: false }));
  }
  if (layout.captions.length > 0) {
    list.push(`<effect${attrs({ id: IDS.title, name: 'Basic Title', uid: BASIC_TITLE_UID })}/>`);
  }
  return list;
}

/** A caption as a Basic Title, switched off: the overlay already draws our captions. */
function titleXml(caption: LaidCaption, localOffset: number, layout: ProjectLayout): string {
  const { rate, size } = layout;
  const fontSize = Math.round(size.width / 18);
  const y = -Math.round(size.height * 0.25);
  const style = attrs({ font: 'Helvetica', fontSize, fontColor: '1 1 1 1', alignment: 'center' });
  const name = caption.text.length > 40 ? `${caption.text.slice(0, 40).trimEnd()}…` : caption.text;
  const styleId = `ts${String(layout.captions.indexOf(caption) + 1)}`;
  return (
    `<title${attrs({
      ref: IDS.title,
      lane: 2,
      offset: frameTimeText(localOffset, rate),
      name,
      start: GENERATOR_START,
      duration: frameTimeText(caption.duration, rate),
      enabled: 0,
    })}>` +
    `<param${attrs({ name: 'Position', key: TITLE_POSITION_KEY, value: `0 ${String(y)}` })}/>` +
    `<text><text-style ref="${styleId}">${escapeXml(caption.text)}</text-style></text>` +
    `<text-style-def id="${styleId}"><text-style${style}/></text-style-def>` +
    '</title>'
  );
}

function overlayXml(span: LaidSpan, layout: ProjectLayout): string {
  if (layout.overlay === undefined) return '';
  const { rate } = layout;
  return `<asset-clip${attrs({
    ref: IDS.overlay,
    lane: 1,
    offset: frameTimeText(span.sourceIn - span.offset, rate),
    name: mediaName(layout.overlay.path),
    start: '0s',
    duration: frameTimeText(layout.duration, rate),
    format: IDS.sequence,
  })}/>`;
}

function hostOf(spans: readonly LaidSpan[], frame: number): number {
  return spans.findIndex((span) => frame >= span.offset && frame < span.offset + span.duration);
}

/** Connected items on spine clip `index`, in its local (source) time. */
function connected(layout: ProjectLayout, index: number): string {
  const span = layout.spans[index];
  if (span === undefined) return '';
  const overlay = index === 0 ? overlayXml(span, layout) : '';
  const titles = layout.captions
    .filter((caption) => hostOf(layout.spans, caption.offset) === index)
    .map((caption) => titleXml(caption, span.sourceIn + caption.offset - span.offset, layout));
  return overlay + titles.join('');
}

function spineXml(layout: ProjectLayout): string {
  const { rate, source } = layout;
  return layout.spans
    .map(
      (span, index) =>
        `<asset-clip${attrs({
          ref: IDS.source,
          offset: frameTimeText(span.offset, rate),
          name: mediaName(source.path),
          start: frameTimeText(span.sourceIn, rate),
          duration: frameTimeText(span.duration, rate),
          format: IDS.sourceFormat,
        })}>` +
        '<adjust-conform type="fill"/>' +
        connected(layout, index) +
        '</asset-clip>',
    )
    .join('\n');
}

/**
 * The cut as FCPXML 1.10, which Final Cut Pro 10.6+ and DaVinci Resolve 18+ import: the source
 * clip's kept spans end to end on the primary storyline (filled to the canvas, as the reel's
 * centre crop), the overlay on lane 1 above them, and the captions as Basic Titles on lane 2,
 * switched off because the overlay already shows them.
 */
export function writeFcpxml(layout: ProjectLayout): string {
  const { rate } = layout;
  const sequence =
    `<sequence${attrs({
      format: IDS.sequence,
      duration: frameTimeText(layout.duration, rate),
      tcStart: '0s',
      tcFormat: 'NDF',
      audioLayout: 'stereo',
      audioRate: '48k',
    })}>` + `<spine>\n${spineXml(layout)}\n</spine></sequence>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    `<fcpxml version="${VERSION}">`,
    `<resources>\n${resources(layout).join('\n')}\n</resources>`,
    `<library><event name="Reelsmith"><project${attrs({ name: layout.name })}>${sequence}</project></event></library>`,
    '</fcpxml>',
    '',
  ].join('\n');
}

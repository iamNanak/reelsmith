import { DOMParser, type Element } from '@xmldom/xmldom';
import type { FrameRate, TimelineSegment } from '@reelsmith/schema';
import { describe, expect, it } from 'vitest';
import { writeFcpxml } from './fcpxml.js';
import { editorRate, fileUrl, formatTime } from './interchange-time.js';
import { projectLayout, type ProjectRequest } from './project-layout.js';
import { writeXmeml } from './xmeml.js';

/** Parses strictly: any error (not well-formed) throws. */
function parse(xml: string): Element {
  const parser = new DOMParser({
    onError: (level, message) => {
      if (level !== 'warning') throw new Error(message);
    },
  });
  const doc = parser.parseFromString(xml, 'text/xml');
  if (doc.documentElement === null) throw new Error('no root');
  return doc.documentElement;
}

function all(root: Element, name: string): Element[] {
  return Array.from(root.getElementsByTagName(name));
}

function one(root: Element, name: string): Element {
  const [first] = all(root, name);
  if (first === undefined) throw new Error(`no <${name}>`);
  return first;
}

function text(root: Element, name: string): string {
  return one(root, name).textContent ?? '';
}

// Kept: 0–2 s, 3.5–6 s, 8–9 s of a 10 s clip.
const SEGMENTS: TimelineSegment[] = [
  { sourceStartMs: 0, sourceEndMs: 2000, outputStartMs: 0 },
  { sourceStartMs: 3500, sourceEndMs: 6000, outputStartMs: 2000 },
  { sourceStartMs: 8000, sourceEndMs: 9000, outputStartMs: 4500 },
];

function request(rate: FrameRate, over: Partial<ProjectRequest> = {}): ProjectRequest {
  return {
    name: 'take one & co',
    source: {
      path: '/clips/My clip <1>.mp4',
      width: 1920,
      height: 1080,
      durationMs: 10_000,
      hasAudio: true,
    },
    rate,
    size: { width: 1080, height: 1920 },
    segments: SEGMENTS,
    overlay: { path: '/clips/take1 overlay.mov' },
    captions: [
      { startMs: 100, endMs: 1500, text: 'Hello & welcome' },
      { startMs: 2100, endMs: 3000, text: 'Second <line>' },
    ],
    ...over,
  };
}

const RATES: { label: string; rate: FrameRate; frame: string; spans: number[][] }[] = [
  // [offset, duration, sourceIn] per span, in frames.
  {
    label: '25',
    rate: { num: 25, den: 1 },
    frame: '1/25s',
    spans: [
      [0, 50, 0],
      [50, 62, 88],
      [112, 25, 200],
    ],
  },
  {
    label: '29.97',
    rate: { num: 30000, den: 1001 },
    frame: '1001/30000s',
    spans: [
      [0, 60, 0],
      [60, 75, 105],
      [135, 30, 240],
    ],
  },
  {
    label: '30',
    rate: { num: 30, den: 1 },
    frame: '1/30s',
    spans: [
      [0, 60, 0],
      [60, 75, 105],
      [135, 30, 240],
    ],
  },
];

describe('project layout', () => {
  it.each(RATES)('cuts on the encoder frame grid at $label fps', ({ rate, spans }) => {
    const layout = projectLayout(request(rate));
    expect(layout.spans.map((s) => [s.offset, s.duration, s.sourceIn])).toEqual(spans);
    const last = layout.spans.at(-1);
    expect(layout.duration).toBe((last?.offset ?? 0) + (last?.duration ?? 0));
  });

  it('keeps spans end to end and drops captions outside the reel', () => {
    const layout = projectLayout(
      request({ num: 30, den: 1 }, { captions: [{ startMs: 9000, endMs: 9500, text: 'gone' }] }),
    );
    for (const [i, span] of layout.spans.entries()) {
      const next = layout.spans[i + 1];
      if (next !== undefined) expect(next.offset).toBe(span.offset + span.duration);
    }
    expect(layout.captions).toEqual([]);
  });
});

describe('FCPXML 1.10', () => {
  it.each(RATES)('writes frame-accurate rational times at $label fps', ({ rate, frame, spans }) => {
    const xml = writeFcpxml(projectLayout(request(rate)));
    const root = parse(xml);
    expect(root.getAttribute('version')).toBe('1.10');
    expect(all(root, 'format')[0]?.getAttribute('frameDuration')).toBe(frame);
    const clips = all(one(root, 'spine'), 'asset-clip').filter((c) => !c.hasAttribute('lane'));
    const er = editorRate(rate);
    const t = (frames: number) => formatTime({ n: frames * er.frameNum, d: er.frameDen });
    expect(clips.map((c) => c.getAttribute('offset'))).toEqual(spans.map(([o]) => t(o ?? 0)));
    expect(clips.map((c) => c.getAttribute('duration'))).toEqual(spans.map(([, d]) => t(d ?? 0)));
    expect(clips.map((c) => c.getAttribute('start'))).toEqual(spans.map(([, , s]) => t(s ?? 0)));
    const total = spans.reduce((sum, [, d]) => sum + (d ?? 0), 0);
    expect(one(root, 'sequence').getAttribute('duration')).toBe(t(total));
  });

  it('sizes the sequence to the canvas, fills it and links the media by file URL', () => {
    const root = parse(writeFcpxml(projectLayout(request({ num: 30, den: 1 }))));
    const [sequence, source] = all(root, 'format');
    expect([sequence?.getAttribute('width'), sequence?.getAttribute('height')]).toEqual([
      '1080',
      '1920',
    ]);
    expect(source?.getAttribute('width')).toBe('1920');
    expect(all(root, 'media-rep')[0]?.getAttribute('src')).toBe(
      'file:///clips/My%20clip%20%3C1%3E.mp4',
    );
    expect(all(root, 'adjust-conform')[0]?.getAttribute('type')).toBe('fill');
    expect(one(root, 'project').getAttribute('name')).toBe('take one & co');
  });

  it('puts the overlay on lane 1 for the whole sequence and captions as off titles on lane 2', () => {
    const root = parse(writeFcpxml(projectLayout(request({ num: 30, den: 1 }))));
    const overlay = all(root, 'asset-clip').find((c) => c.getAttribute('lane') === '1');
    expect(overlay?.getAttribute('duration')).toBe(one(root, 'sequence').getAttribute('duration'));
    expect(overlay?.getAttribute('offset')).toBe('0s');
    const titles = all(root, 'title');
    expect(titles.map((t) => [t.getAttribute('lane'), t.getAttribute('enabled')])).toEqual([
      ['2', '0'],
      ['2', '0'],
    ]);
    // 2.1 s output is 0.1 s into span 2, whose source starts at 3.5 s: 3.6 s = frame 108.
    expect(titles[1]?.getAttribute('offset')).toBe('18/5s');
    expect(all(root, 'text-style')[0]?.textContent).toBe('Hello & welcome');
  });

  it('writes no overlay or title resources when there are none', () => {
    const bare = { ...request({ num: 25, den: 1 }), captions: [] };
    delete bare.overlay;
    const root = parse(writeFcpxml(projectLayout(bare)));
    expect(all(root, 'asset')).toHaveLength(1);
    expect(all(root, 'effect')).toHaveLength(0);
  });
});

describe('Premiere XML (xmeml 4)', () => {
  it.each(RATES)('writes cut spans in frames at $label fps', ({ rate, spans }) => {
    const root = parse(writeXmeml(projectLayout(request(rate))));
    expect(root.getAttribute('version')).toBe('4');
    const er = editorRate(rate);
    expect(text(one(root, 'sequence'), 'timebase')).toBe(String(er.timebase));
    expect(text(one(root, 'sequence'), 'ntsc')).toBe(er.ntsc ? 'TRUE' : 'FALSE');
    const [cut] = all(one(root, 'video'), 'track');
    const clips = all(cut as Element, 'clipitem');
    const edges = clips.map((c) => ['start', 'end', 'in', 'out'].map((n) => Number(text(c, n))));
    expect(edges).toEqual(spans.map(([o = 0, d = 0, s = 0]) => [o, o + d, s, s + d]));
  });

  it('puts the overlay on video track 2 and links stereo sound', () => {
    const root = parse(writeXmeml(projectLayout(request({ num: 30000, den: 1001 }))));
    const tracks = all(one(root, 'video'), 'track');
    expect(tracks).toHaveLength(2);
    const overlay = one(tracks[1] as Element, 'clipitem');
    expect([text(overlay, 'start'), text(overlay, 'end')]).toEqual(['0', '165']);
    expect(text(overlay, 'pathurl')).toBe('file://localhost/clips/take1%20overlay.mov');
    const audio = all(root, 'audio').find((a) => a.parentNode?.parentNode?.nodeName === 'sequence');
    expect(all(audio as Element, 'track')).toHaveLength(2);
    expect(all(one(tracks[0] as Element, 'clipitem'), 'link')).toHaveLength(3);
    expect(text(one(tracks[0] as Element, 'clipitem'), 'value')).toBe('177.7778');
  });
});

describe('file URLs', () => {
  it('encodes spaces and keeps a Windows drive', () => {
    expect(fileUrl('/a b/c#1.mp4')).toBe('file:///a%20b/c%231.mp4');
    expect(fileUrl('C:\\Clips\\take 1.mp4')).toBe('file:///C:/Clips/take%201.mp4');
  });
});

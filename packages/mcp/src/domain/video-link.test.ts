import { describe, expect, it } from 'vitest';
import { parseVideoLink } from './video-link.js';

const ID = 'dY7Gt90_O98';
const CANON = `https://www.youtube.com/watch?v=${ID}`;

describe('parseVideoLink: accepted forms', () => {
  const forms = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc123&t=42`,
    `https://youtu.be/${ID}/`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/watch?v=${ID}&t=90s&list=PL123&index=3&si=x&feature=share`,
    `https://www.youtube.com/watch?list=PL123&v=${ID}`,
    `  https://www.youtube.com/watch?v=${ID}  \n`,
    `youtube.com/watch?v=${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `youtu.be/${ID}`,
    `HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`,
    `http://youtu.be/${ID}`,
  ];
  it.each(forms)('accepts %j', (raw) => {
    const result = parseVideoLink(raw);
    expect(result).toEqual({ ok: true, value: { videoId: ID, url: CANON } });
  });
});

describe('parseVideoLink: refusals', () => {
  const cases: Array<[string, string]> = [
    ['', 'LINK_INVALID'],
    ['   ', 'LINK_INVALID'],
    ['hello there', 'LINK_INVALID'],
    ['https://', 'LINK_INVALID'],
    ['https://vimeo.com/12345', 'LINK_UNSUPPORTED'],
    ['https://example.com/watch?v=dY7Gt90_O98', 'LINK_UNSUPPORTED'],
    ['https://notyoutube.com/watch?v=dY7Gt90_O98', 'LINK_UNSUPPORTED'],
    ['https://youtube.com.evil.com/watch?v=dY7Gt90_O98', 'LINK_UNSUPPORTED'],
    ['ftp://youtu.be/dY7Gt90_O98', 'LINK_UNSUPPORTED'],
    ['file:///etc/passwd', 'LINK_UNSUPPORTED'],
    ['https://www.youtube.com/playlist?list=PL123', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/@somebody', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/channel/UC123', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/c/name', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/user/name', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/results?search_query=cats', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/watch', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/watch?v=short', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/watch?v=dY7Gt90_O98X', 'LINK_NOT_A_VIDEO'],
    ['https://www.youtube.com/', 'LINK_NOT_A_VIDEO'],
    ['https://youtu.be/', 'LINK_NOT_A_VIDEO'],
    ['https://youtu.be/bad', 'LINK_NOT_A_VIDEO'],
  ];
  it.each(cases)('%j -> %s', (raw, code) => {
    const result = parseVideoLink(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe(code);
    expect(result.error.message.length).toBeGreaterThan(0);
    expect(result.error.hint?.length).toBeGreaterThan(0);
  });

  it('says only YouTube works for another site', () => {
    const result = parseVideoLink('https://vimeo.com/1');
    expect(!result.ok && result.error.message).toBe('Only YouTube links work for now.');
  });
});

describe('parseVideoLink: playlists and ports', () => {
  it('refuses an embedded playlist as not a video', () => {
    const r = parseVideoLink('https://www.youtube.com/embed/videoseries?list=PL123');
    expect(!r.ok && r.error.code).toBe('LINK_NOT_A_VIDEO');
  });
  it.each([`https://www.youtube.com:443/watch?v=${ID}`, `youtu.be:443/${ID}`])(
    'accepts a host with a port: %s',
    (raw) => {
      expect(parseVideoLink(raw)).toEqual({ ok: true, value: { videoId: ID, url: CANON } });
    },
  );
});

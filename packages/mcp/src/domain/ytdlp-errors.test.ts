import { describe, expect, it } from 'vitest';
import { classifyYtDlpError, downloaderMissing } from './ytdlp-errors.js';

const cases: Array<[string, string]> = [
  ['ERROR: [youtube] AAAAAAAAAAA: This video is unavailable', 'LINK_UNAVAILABLE'],
  [
    'ERROR: [youtube] X: Video unavailable. This video has been removed by the uploader',
    'LINK_UNAVAILABLE',
  ],
  [
    'ERROR: [youtube] X: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.',
    'LINK_BOT_CHECK',
  ],
  [
    "ERROR: [youtube] X: Sign in to confirm you're not a bot. Use --cookies-from-browser",
    'LINK_BOT_CHECK',
  ],
  [
    "ERROR: [youtube] X: Private video. Sign in if you've been granted access to this video",
    'LINK_PRIVATE',
  ],
  [
    'ERROR: [youtube] X: Join this channel to get access to members-only content like this video, and other exclusive perks.',
    'LINK_MEMBERS_ONLY',
  ],
  [
    'ERROR: [youtube] X: Sign in to confirm your age. This video may be inappropriate for some users.',
    'LINK_SIGN_IN',
  ],
  [
    'ERROR: [youtube] X: The uploader has not made this video available in your country',
    'LINK_GEO_BLOCKED',
  ],
  ['ERROR: unable to download video data: HTTP Error 403: Forbidden', 'DOWNLOADER_OUTDATED'],
  ['ERROR: [youtube] X: nsig extraction failed', 'DOWNLOADER_OUTDATED'],
  ['ERROR: [youtube] X: Signature extraction failed: Some error', 'DOWNLOADER_OUTDATED'],
  [
    'ERROR: [youtube] X: Unable to download API page: <urlopen error [Errno 8] nodename nor servname provided, or not known>',
    'LINK_NETWORK',
  ],
  [
    'ERROR: [youtube] X: Unable to download webpage: Temporary failure in name resolution',
    'LINK_NETWORK',
  ],
  ['ERROR: [youtube] X: <urlopen error [Errno 60] Operation timed out>', 'LINK_NETWORK'],
  ['ERROR: [youtube] X: Unable to extract nsig function code', 'DOWNLOADER_OUTDATED'],
  ['ERROR: this designsignature of the insignia is odd', 'DOWNLOAD_FAILED'],
  ['ERROR: something nobody has seen before', 'DOWNLOAD_FAILED'],
  ['', 'DOWNLOAD_FAILED'],
];

describe('classifyYtDlpError', () => {
  it.each(cases)('%s -> %s', (line, code) => {
    const e = classifyYtDlpError(line);
    expect(e.code).toBe(code);
    expect(e.message.length).toBeGreaterThan(0);
    expect(e.hint?.length).toBeGreaterThan(0);
  });

  it('matches the LAST ERROR line, case-insensitively, ignoring other lines', () => {
    const tail = [
      'WARNING: something',
      'ERROR: [youtube] X: This video is unavailable',
      '[download] noise',
      'error: [youtube] x: PRIVATE VIDEO. sign in',
      'trailing noise without prefix',
    ].join('\n');
    expect(classifyYtDlpError(tail).code).toBe('LINK_PRIVATE');
  });

  it('bot check hint says update, deno, no VPN, and that cookies are never used', () => {
    const hint =
      classifyYtDlpError('ERROR: [youtube] X: Sign in to confirm you’re not a bot').hint ?? '';
    expect(hint).toMatch(/update yt-dlp/i);
    expect(hint).toMatch(/deno/i);
    expect(hint).toMatch(/VPN/);
    expect(hint).toMatch(/never uses browser cookies/i);
  });

  it('outdated hint lists the three update commands', () => {
    const hint = classifyYtDlpError('ERROR: nsig extraction failed').hint ?? '';
    expect(hint).toContain('brew upgrade yt-dlp');
    expect(hint).toContain('pip install -U yt-dlp');
    expect(hint).toContain('yt-dlp -U');
  });

  it('falls back to the last 400 characters of stderr as the hint', () => {
    const stderr = `ERROR: odd ${'x'.repeat(1000)}END`;
    const e = classifyYtDlpError(stderr);
    expect(e.code).toBe('DOWNLOAD_FAILED');
    expect(e.hint).toBe(stderr.slice(-400));
  });
});

describe('downloaderMissing', () => {
  it('names yt-dlp and tells how to install it', () => {
    const e = downloaderMissing();
    expect(e.code).toBe('DOWNLOADER_MISSING');
    expect(e.message).toMatch(/yt-dlp is not installed/);
    expect(e.hint).toContain('brew install yt-dlp');
    expect(e.hint).toContain('https://github.com/yt-dlp/yt-dlp#installation');
  });
});

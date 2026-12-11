import { describe, expect, it } from 'vitest';
import {
  formatMb,
  installErrorText,
  installKey,
  musicDownloadBytes,
  trackLabel,
} from './install-text.js';

describe('install text', () => {
  it('labels tracks with their size only when not installed', () => {
    expect(trackLabel({ title: 'Lo-fi', installed: false, sizeBytes: 7_300_000 })).toBe(
      'Lo-fi (not installed, 7.3 MB)',
    );
    expect(trackLabel({ title: 'Lo-fi', installed: true, sizeBytes: 7_300_000 })).toBe('Lo-fi');
  });
  it('formats megabytes', () => {
    expect(formatMb(147_200_000)).toBe('147 MB');
    expect(formatMb(7_300_000)).toBe('7.3 MB');
  });
  it('sums only music that is not installed', () => {
    const d = { title: '', licence: '' };
    expect(
      musicDownloadBytes({
        downloads: [
          { ...d, id: 'music:a', kind: 'music', state: 'available', downloadBytes: 100 },
          { ...d, id: 'music:b', kind: 'music', state: 'installed', downloadBytes: 50 },
          { ...d, id: 'font:x', kind: 'font', state: 'available', downloadBytes: 9 },
        ],
      }),
    ).toBe(100);
  });
  it('turns error codes into plain text', () => {
    expect(installErrorText({ code: 'ASSET_DOWNLOAD_FAILED', message: 'x' })).toBe(
      "Couldn't download — check your connection, then Retry (it resumes)",
    );
    expect(installErrorText({ code: 'ASSET_CHECKSUM', message: 'x' })).toBe(
      'Download was corrupted — Retry',
    );
    expect(installErrorText({ code: 'ABORTED', message: 'x' })).toBe('Download cancelled');
    expect(installErrorText(undefined)).toBe('Download failed — Retry');
  });
  it('keys a selection the same way every time', () => {
    expect(installKey({ ids: ['music:b', 'music:a'] })).toBe('music:a,music:b');
    expect(installKey({ kind: 'music', all: true })).toBe('music:all');
  });
});

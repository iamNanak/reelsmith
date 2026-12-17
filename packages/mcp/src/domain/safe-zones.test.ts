import { describe, expect, it } from 'vitest';
import { appUiMargins, safeZoneIssues } from './safe-zones.js';

describe('safeZoneIssues', () => {
  it('passes a caption band clear of every app UI', () => {
    const box = { x: 130, y: 1100, width: 760, height: 300 };
    expect(safeZoneIssues(new Map([['9:16', box]]))).toEqual([]);
  });

  it('names each app whose UI covers the band and the bottomY that clears them', () => {
    const box = { x: 130, y: 1300, width: 770, height: 236 };
    const [issue] = safeZoneIssues(new Map([['9:16', box]]));
    expect(issue?.path).toBe('captions.tweaks.bottomY');
    expect(issue?.message).toContain(
      'TikTok (the description and sound line, the like and share column)',
    );
    expect(issue?.message).toContain('YouTube Shorts (the description and sound line)');
    expect(issue?.hint).toContain('bottomY to 1497');
  });

  it('checks only 9:16', () => {
    const box = { x: 0, y: 0, width: 1920, height: 1080 };
    expect(safeZoneIssues(new Map([['16:9', box]]))).toEqual([]);
  });
});

describe('appUiMargins', () => {
  it('takes the largest top and right cover over every app', () => {
    expect(appUiMargins()).toEqual({ top: 0.15, right: 0.17 });
  });
});

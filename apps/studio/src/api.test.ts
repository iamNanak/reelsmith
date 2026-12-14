import { describe, expect, it } from 'vitest';
import { errorText } from './api.js';

const AGENT_NOT_FOUND = 'Check the path; drag the file into the chat to paste its exact path.';
const AGENT_NOT_READABLE =
  'Open System Settings → Privacy & Security → Files and Folders (or Full Disk Access) and allow the app that runs Reelsmith (Claude, Terminal, Codex…) to read that folder, then try again. Or move the clip to ~/Movies.';

describe('errorText', () => {
  it('keeps a plain string error', () => {
    expect(errorText({ ok: false, error: 'Lost the bridge' })).toBe('Lost the bridge');
  });

  it('joins message and hint for other codes', () => {
    const error = { code: 'PLAN_INVALID', message: 'Bad plan.', hint: 'Fix cuts[0].' };
    expect(errorText({ ok: false, error })).toBe('Bad plan. — Fix cuts[0].');
  });

  it('words the missing-clip hint for the Studio, not for an agent chat', () => {
    const error = {
      code: 'CLIP_NOT_FOUND',
      message: 'There is no file at /a.mov.',
      hint: AGENT_NOT_FOUND,
    };
    const text = errorText({ ok: false, error });
    expect(text).toMatch(/^There is no file at \/a\.mov\. — /);
    expect(text).not.toMatch(/chat/i);
    expect(text).toMatch(/paste/i);
  });

  it('words the missing B-roll file hint for the Studio too', () => {
    const error = {
      code: 'BROLL_FILE_NOT_FOUND',
      message: 'There is no B-roll file at /b.mov.',
      hint: AGENT_NOT_FOUND,
    };
    expect(errorText({ ok: false, error })).not.toMatch(/chat/i);
  });

  it('words the macOS privacy hint for the app that started the Studio', () => {
    const error = {
      code: 'CLIP_NOT_READABLE',
      message: 'macOS did not let Reelsmith read /a.mov.',
      hint: AGENT_NOT_READABLE,
    };
    const text = errorText({ ok: false, error });
    expect(text).not.toMatch(/Claude|Codex/);
    expect(text).toMatch(/Reelsmith Studio/);
    expect(text).toMatch(/Privacy & Security/);
  });

  it('adds no hint to an unreadable clip the engine gave none for', () => {
    const error = { code: 'CLIP_NOT_READABLE', message: 'Cannot read /a.mov: EIO' };
    expect(errorText({ ok: false, error })).toBe('Cannot read /a.mov: EIO');
  });

  it('falls back to the answer text, then a generic line', () => {
    expect(errorText({ ok: false, text: 'No luck' })).toBe('No luck');
    expect(errorText({ ok: false })).toBe('Something went wrong');
  });
});

describe('errorText for links', () => {
  const hinted = (code: string) =>
    errorText({ ok: false, error: { code, message: 'M.', hint: 'engine hint for the agent' } });

  it.each([
    ['DOWNLOADER_MISSING', 'brew install yt-dlp'],
    ['DOWNLOADER_OUTDATED', 'brew upgrade yt-dlp'],
    ['LINK_BOT_CHECK', 'not a bot'],
    ['LINK_RANGE_NEEDS_FFMPEG', 'brew install ffmpeg'],
    ['DISK_FULL', 'Free some disk space'],
  ])('%s gets the Studio hint', (code, part) => {
    const text = hinted(code);
    expect(text).toContain(part);
    expect(text).not.toContain('engine hint');
  });

  it('keeps the engine hint for other link codes', () => {
    expect(hinted('LINK_PRIVATE')).toBe('M. — engine hint for the agent');
  });
});

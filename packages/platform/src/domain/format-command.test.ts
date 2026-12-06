import { describe, expect, it } from 'vitest';
import { formatCommand } from './format-command.js';

describe('formatCommand', () => {
  it('joins plain arguments with spaces', () => {
    expect(formatCommand('ffmpeg', ['-i', 'in.mp4', '-y', 'out.mp4'])).toBe(
      'ffmpeg -i in.mp4 -y out.mp4',
    );
  });

  it('single-quotes arguments with spaces, shell characters or non-ASCII', () => {
    expect(formatCommand('cat', ['my clip.mp4', 'é', '$HOME', ''])).toBe(
      "cat 'my clip.mp4' 'é' '$HOME' ''",
    );
  });

  it('escapes single quotes inside an argument', () => {
    expect(formatCommand('echo', ["it's"])).toBe("echo 'it'\\''s'");
  });
});

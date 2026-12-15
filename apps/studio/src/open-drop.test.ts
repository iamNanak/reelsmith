import { describe, expect, it } from 'vitest';
import { pickDroppedVideo } from './open-drop.js';

const file = (name: string, type = '') => ({ name, type });

describe('pickDroppedVideo', () => {
  it('asks for a file when nothing was dropped', () => {
    expect(pickDroppedVideo([])).toEqual({ message: 'Drop a video file, not a link or text.' });
  });

  it('takes a file by its video type', () => {
    const clip = file('take', 'video/quicktime');
    expect(pickDroppedVideo([clip])).toEqual({ file: clip });
  });

  it('takes a file by its extension when the browser gives no type', () => {
    const clip = file('Take 1.MOV');
    expect(pickDroppedVideo([clip])).toEqual({ file: clip });
  });

  it('skips other files and takes the first video', () => {
    const first = file('a.mp4', 'video/mp4');
    const picked = pickDroppedVideo([file('notes.txt', 'text/plain'), first, file('b.webm')]);
    expect(picked).toEqual({ file: first });
  });

  it('refuses a drop with no video in it', () => {
    expect(pickDroppedVideo([file('photo.jpg', 'image/jpeg')])).toEqual({
      message: 'That is not a video. Drop a .mov, .mp4 or .webm.',
    });
  });
});

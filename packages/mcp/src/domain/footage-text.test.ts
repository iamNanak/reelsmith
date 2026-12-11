import { describe, expect, it } from 'vitest';
import { clearOfText } from './footage-text.js';

const wide = { width: 1920, height: 1080 };
const tall = { width: 1080, height: 1920 };
const frame = { width: 1080, height: 1920 };
const none = { top: 0, bottom: 0 };
const caption = (y: number) => ({ y, height: 0.03, confidence: 1 });

describe('clearOfText', () => {
  it('keeps the shot’s crop when no text falls inside it', () => {
    const crop = { top: 0, bottom: 0.25 };
    const req = { crop, texts: [caption(0.85)], source: wide, box: frame, maxUpscale: 1.3 };
    expect(clearOfText(req)).toEqual(crop);
  });

  it('tightens the crop above a caption low in the picture', () => {
    const req = { crop: none, texts: [caption(0.8)], source: wide, box: frame, maxUpscale: 1.3 };
    expect(clearOfText(req)).toEqual({ top: 0, bottom: 0.212 });
  });

  it('drops the window when a caption at 60% leaves no band tall enough', () => {
    const req = { crop: none, texts: [caption(0.585)], source: wide, box: frame, maxUpscale: 1.3 };
    expect(clearOfText(req)).toBeUndefined();
  });

  it('drops the window when clearing the text would blow the picture up too far', () => {
    const req = { crop: none, texts: [caption(0.7)], source: tall, box: frame, maxUpscale: 1.3 };
    expect(clearOfText(req)).toBeUndefined();
    expect(clearOfText({ ...req, maxUpscale: 1.5 })).toEqual({ top: 0, bottom: 0.312 });
  });

  it('ignores faint guesses', () => {
    const faint = { ...caption(0.5), confidence: 0.1 };
    const req = { crop: none, texts: [faint], source: wide, box: frame, maxUpscale: 1.3 };
    expect(clearOfText(req)).toEqual(none);
  });
});

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { createFsImageSource } from './fs-image-source.adapter.js';

const dir = mkdtempSync(join(tmpdir(), 'rs-images-'));

function picture(name: string, width: number, height: number): string {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, width, height);
  const path = join(dir, name);
  writeFileSync(
    path,
    name.endsWith('.png') ? canvas.toBuffer('image/png') : canvas.toBuffer('image/jpeg'),
  );
  return path;
}

describe('createFsImageSource', () => {
  it('decodes a PNG or JPEG by absolute path into unpremultiplied RGBA', () => {
    const images = createFsImageSource();
    for (const path of [picture('red.png', 6, 4), picture('red.jpg', 6, 4)]) {
      const image = images.image(path);
      expect(image).toMatchObject({ width: 6, height: 4 });
      expect(image?.data.length).toBe(6 * 4 * 4);
      expect(image?.data[0]).toBeGreaterThan(240);
      expect(image?.data[3]).toBe(255);
    }
  });

  it('scales a big picture down to the longest side it keeps', () => {
    const image = createFsImageSource({ maxSide: 50 }).image(picture('big.png', 200, 100));
    expect(image).toMatchObject({ width: 50, height: 25 });
  });

  it('keeps the 2160 long-side cap for pictures no more than twice as long as wide', () => {
    const image = createFsImageSource().image(picture('photo.png', 4000, 3000));
    expect(image).toMatchObject({ width: 2160, height: 1620 });
  });

  it('keeps a very tall page 1080 wide so its text stays sharp', () => {
    const image = createFsImageSource().image(picture('page.png', 1290, 12000));
    expect(image?.width).toBe(1080);
    expect(Math.abs((image?.height ?? 0) - 10047)).toBeLessThanOrEqual(1);
  });

  it('caps the long side of a very tall page at 16384', () => {
    const image = createFsImageSource().image(picture('scroll.png', 1000, 40000));
    expect(image).toMatchObject({ width: 410, height: 16384 });
  });

  it('knows nothing of relative paths, other files, missing or broken pictures', () => {
    const images = createFsImageSource();
    const broken = join(dir, 'broken.jpg');
    writeFileSync(broken, 'not a jpeg');
    const text = join(dir, 'notes.txt');
    writeFileSync(text, 'hello');
    expect(images.image('red.png')).toBeUndefined();
    expect(images.image(text)).toBeUndefined();
    expect(images.image(join(dir, 'gone.png'))).toBeUndefined();
    expect(images.image(broken)).toBeUndefined();
    expect(createFsImageSource({ maxBytes: 10 }).image(picture('small.png', 4, 4))).toBeUndefined();
  });

  it('finds a picture written after a miss, with the same source', () => {
    const images = createFsImageSource();
    const later = join(dir, 'later.png');
    expect(images.image(later)).toBeUndefined();
    picture('later.png', 3, 3);
    expect(images.image(later)).toMatchObject({ width: 3, height: 3 });
  });

  it('decodes each picture once while it stays in the cache', () => {
    const images = createFsImageSource({ maxCached: 1 });
    const a = picture('a.png', 2, 2);
    const b = picture('b.png', 2, 2);
    const first = images.image(a);
    expect(images.image(a)).toBe(first);
    images.image(b);
    expect(images.image(a)).not.toBe(first);
  });

  describe('emoji refs', () => {
    const emojiDir = mkdtempSync(join(tmpdir(), 'rs-emoji-'));
    mkdirSync(join(emojiDir, 'noto'));
    const canvas = createCanvas(4, 4);
    canvas.getContext('2d').fillRect(0, 0, 4, 4);
    writeFileSync(join(emojiDir, 'noto', 'emoji_u1f525.png'), canvas.toBuffer('image/png'));
    const emoji = { dir: emojiDir, fileFor: (code: string) => `noto/emoji_u${code}.png` };

    it('decodes emoji:<code> from the emoji pack folder', () => {
      const image = createFsImageSource({ emoji }).image('emoji:1f525');
      expect(image).toMatchObject({ width: 4, height: 4 });
      expect(image?.data.length).toBe(4 * 4 * 4);
    });

    it('knows no emoji without the pack option, or when its file is missing', () => {
      expect(createFsImageSource().image('emoji:1f525')).toBeUndefined();
      expect(createFsImageSource({ emoji }).image('emoji:1f600')).toBeUndefined();
      expect(createFsImageSource({ emoji }).image('emoji:../noto/emoji_u1f525')).toBeUndefined();
    });

    it('finds an emoji installed after a miss, with the same source', () => {
      const images = createFsImageSource({ emoji });
      expect(images.image('emoji:1f680')).toBeUndefined();
      writeFileSync(join(emojiDir, 'noto', 'emoji_u1f680.png'), canvas.toBuffer('image/png'));
      expect(images.image('emoji:1f680')).toMatchObject({ width: 4, height: 4 });
    });

    it('still decodes pictures by absolute path with the pack option', () => {
      const image = createFsImageSource({ emoji }).image(picture('also.png', 2, 2));
      expect(image).toMatchObject({ width: 2, height: 2 });
    });
  });
});

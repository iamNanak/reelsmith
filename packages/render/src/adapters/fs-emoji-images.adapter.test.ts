import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { createFsEmojiImages } from './fs-emoji-images.adapter.js';

function redPng(): Buffer {
  const canvas = createCanvas(8, 8);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 8, 8);
  return canvas.toBuffer('image/png');
}

describe('createFsEmojiImages', () => {
  it('decodes the files it finds at a fixed size and names the ones it does not', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'emoji-'));
    mkdirSync(join(dir, 'noto'));
    writeFileSync(join(dir, 'noto', 'emoji_u1f525.png'), redPng());
    const images = createFsEmojiImages({ dir, fileFor: (code) => `noto/emoji_u${code}.png` });
    const loaded = await images.load(['1f525', '2764', '1f525']);
    expect(loaded.missing).toEqual(['2764']);
    const fire = loaded.images.image('emoji:1f525');
    expect(fire?.width).toBe(192);
    expect([...(fire?.data.subarray(0, 4) ?? [])]).toEqual([255, 0, 0, 255]);
    expect(loaded.images.image('emoji:2764')).toBeUndefined();
  });
});

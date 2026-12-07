import { describe, expect, it } from 'vitest';
import { downloadCommand, MODEL_CATALOG } from './model-catalog.js';

const selfie = MODEL_CATALOG.find((model) => model.kind === 'segmentation');
if (selfie === undefined) throw new Error('no segmentation model in the catalog');

describe('downloadCommand', () => {
  it('makes the folder and downloads with curl on macOS and Linux', () => {
    expect(downloadCommand(selfie, '/Users/me/models')).toBe(
      `mkdir -p "/Users/me/models" && curl -L --fail -o "/Users/me/models/${selfie.file}" ${selfie.url}`,
    );
  });

  it('uses curl.exe with --create-dirs and a backslash path on Windows', () => {
    expect(downloadCommand(selfie, 'C:\\Users\\me\\models\\', 'win32')).toBe(
      `curl.exe -L --fail --create-dirs -o "C:\\Users\\me\\models\\${selfie.file}" ${selfie.url}`,
    );
  });
});

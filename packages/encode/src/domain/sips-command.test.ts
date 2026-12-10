import { expect, it } from 'vitest';
import { sipsArgs, sipsUprightArgs } from './sips-command.js';

it('keeps a path with spaces and ü as one argument', () => {
  expect(sipsArgs('/Users/jü rg/my photo.heic', '/tmp/work dir/a.png')).toEqual([
    '-s',
    'format',
    'png',
    '/Users/jü rg/my photo.heic',
    '--out',
    '/tmp/work dir/a.png',
  ]);
});

it('turns a picture upright in place, one step per run, in EXIF order', () => {
  expect(sipsUprightArgs(1, '/w/a b.png')).toEqual([]);
  expect(sipsUprightArgs(6, '/w/a b.png')).toEqual([
    ['-r', '90', '/w/a b.png', '--out', '/w/a b.png'],
  ]);
  expect(sipsUprightArgs(7, '/w/a.png')).toEqual([
    ['-r', '90', '/w/a.png', '--out', '/w/a.png'],
    ['-f', 'vertical', '/w/a.png', '--out', '/w/a.png'],
  ]);
});

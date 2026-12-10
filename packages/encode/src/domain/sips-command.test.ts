import { expect, it } from 'vitest';
import { sipsArgs } from './sips-command.js';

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

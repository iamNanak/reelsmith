import { describe, expect, it } from 'vitest';
import { linkRequest } from './link-open.js';

describe('linkRequest', () => {
  it('is undefined for an empty or blank link', () => {
    expect(linkRequest({ url: '', from: '1:00', to: '' })).toBeUndefined();
    expect(linkRequest({ url: '   ', from: '', to: '' })).toBeUndefined();
  });

  it('trims the link and leaves out an empty range', () => {
    expect(linkRequest({ url: '  https://youtu.be/abc ', from: ' ', to: '' })).toEqual({
      url: 'https://youtu.be/abc',
    });
  });

  it('keeps trimmed From and To when given', () => {
    expect(linkRequest({ url: 'https://youtu.be/abc', from: ' 12:30 ', to: '18:00 ' })).toEqual({
      url: 'https://youtu.be/abc',
      from: '12:30',
      to: '18:00',
    });
  });

  it('keeps only one end of the range when only one is given', () => {
    expect(linkRequest({ url: 'https://youtu.be/abc', from: '', to: '5:00' })).toEqual({
      url: 'https://youtu.be/abc',
      to: '5:00',
    });
  });
});

import { describe, expect, it } from 'vitest';
import { entranceFor, familyEntrance } from './motion-family.js';

describe('familyEntrance', () => {
  it('maps each reel motion family to its entrance', () => {
    expect(familyEntrance('pop')).toBe('pop');
    expect(familyEntrance('slide')).toBe('slide-up');
    expect(familyEntrance('type')).toBe('type');
  });
});

describe('entranceFor', () => {
  it('is undefined with no family and no data.entrance (today’s rise and fade)', () => {
    expect(entranceFor({ data: {} })).toBeUndefined();
  });

  it('uses the family when data names no entrance', () => {
    expect(entranceFor({ family: 'slide', data: {} })).toBe('slide-up');
  });

  it('lets a known data.entrance win over the family', () => {
    expect(entranceFor({ family: 'pop', data: { entrance: 'bounce' } })).toBe('bounce');
    expect(entranceFor({ data: { entrance: 'fade' } })).toBe('fade');
  });

  it('ignores a data.entrance that is not a known entrance name', () => {
    expect(entranceFor({ family: 'type', data: { entrance: 'wobble' } })).toBe('type');
    expect(entranceFor({ data: { entrance: 3 } })).toBeUndefined();
  });
});

import { describe, it, expect } from 'vitest';
import { parseCount, median, outlierRatio, viewsPerHour } from '../src/metrics';

describe('parseCount', () => {
  it.each([
    ['1,234', 1234],
    ['12.3K', 12300],
    ['1.2M', 1200000],
    ['3B', 3000000000],
    ['987', 987],
    ['  45k ', 45000],
    ['1 234', 1234],
  ])('reads %s as %d', (text, n) => expect(parseCount(text)).toBe(n));
  it.each(['', 'likes', 'abc', null, undefined])('returns null for %s', (t) => expect(parseCount(t as string)).toBeNull());
});

describe('median', () => {
  it('handles odd and even lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('returns null for an empty list', () => expect(median([])).toBeNull());
});

describe('outlierRatio', () => {
  it('compares views with the peers median', () => expect(outlierRatio(5000, [1000, 1000, 1000, 1000, 1000, 1000])).toBe(5));
  it('needs at least 5 peers', () => expect(outlierRatio(5000, [1000, 1000])).toBeNull());
  it('returns null when the median is zero', () => expect(outlierRatio(10, [0, 0, 0, 0, 0])).toBeNull());
});

describe('viewsPerHour', () => {
  it('divides view change by hours', () => {
    const a = { views: 1000, taken_at: '2026-12-24T00:00:00Z' };
    const b = { views: 4000, taken_at: '2026-12-24T03:00:00Z' };
    expect(viewsPerHour(a, b)).toBe(1000);
  });
  it('returns null for missing or same-time readings', () => {
    expect(viewsPerHour({ views: null, taken_at: '2026-12-24T00:00:00Z' }, { views: 5, taken_at: '2026-12-24T01:00:00Z' })).toBeNull();
    expect(viewsPerHour({ views: 1, taken_at: '2026-12-24T00:00:00Z' }, { views: 5, taken_at: '2026-12-24T00:00:00Z' })).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { formatCount, toCount } from '../src/metrics';

describe('formatCount', () => {
  it.each([
    [null, '—'], [undefined, '—'], [0, '0'], [999, '999'], [1000, '1K'], [1500, '1.5K'], [12_345, '12.3K'], [999_499, '999K'],
    [999_999, '1M'], [2_000_000, '2M'], [32_500_000, '32.5M'], [19_612_345, '19.6M'],
    [6_283_456_789, '6.28B'], [1_981_234_567, '1.98B'], [3_100_000_000, '3.1B'], [12_400_000_000, '12.4B'], [1.2e12, '1.2T'],
  ])('%s -> %s', (n, s) => expect(formatCount(n as number | null | undefined)).toBe(s));

  it('reads numbers that arrive as text (bigint from the database, JSON strings)', () => {
    expect(formatCount('6283456789')).toBe('6.28B');
    expect(formatCount(' 32500000 ')).toBe('32.5M');
    expect(formatCount(BigInt('1981234567'))).toBe('1.98B');
  });
  it('shows a dash for things that are not counts', () => {
    expect(formatCount('6.28B')).toBe('—');
    expect(formatCount(Number.NaN)).toBe('—');
    expect(formatCount(-5)).toBe('—');
    expect(formatCount('')).toBe('—');
  });
});

describe('toCount', () => {
  it('turns numbers, digit strings and bigints into safe numbers', () => {
    expect(toCount(5)).toBe(5);
    expect(toCount('6283456789')).toBe(6283456789);
    expect(toCount(BigInt(7))).toBe(7);
    expect(toCount(null)).toBeNull();
    expect(toCount('abc')).toBeNull();
    expect(toCount(-1)).toBeNull();
    expect(toCount(2.7)).toBe(3);
  });
});

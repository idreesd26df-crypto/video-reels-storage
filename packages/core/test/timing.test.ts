import { describe, it, expect } from 'vitest';
import { backoffMs, orFallback, TimeoutError, withTimeout } from '../src/timing';

describe('time limits', () => {
  it('passes a quick answer through', async () => {
    expect(await withTimeout(Promise.resolve(7), 50)).toBe(7);
  });
  it('rejects a wait that never ends with TimeoutError and its message', async () => {
    await expect(withTimeout(new Promise(() => {}), 20, 'session check timed out')).rejects.toEqual(expect.objectContaining({ name: 'TimeoutError', message: 'session check timed out' }));
    await expect(withTimeout(new Promise(() => {}), 20)).rejects.toBeInstanceOf(TimeoutError);
  });
  it('keeps the original error when it fails in time', async () => {
    await expect(withTimeout(Promise.reject(new Error('refused')), 50)).rejects.toThrow('refused');
  });
  it('orFallback gives the fallback instead of failing (optional extras like captions)', async () => {
    expect(await orFallback(new Promise(() => {}), 10, null)).toBeNull();
    expect(await orFallback(Promise.reject(new Error('x')), 10, 'none')).toBe('none');
    expect(await orFallback(Promise.resolve('captions'), 10, null)).toBe('captions');
  });
  it('retry gaps double from 1 s and stop at the cap', () => {
    expect([1, 2, 3, 4].map((n) => backoffMs(n))).toEqual([1000, 2000, 4000, 8000]);
    expect(backoffMs(30)).toBe(120_000);
    expect(backoffMs(10, 5000)).toBe(5000);
    expect(backoffMs(0)).toBe(1000);
  });
});

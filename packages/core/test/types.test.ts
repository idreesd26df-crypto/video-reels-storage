import { describe, it, expect } from 'vitest';
import { SavePayloadSchema } from '../src/types';

const base = {
  client_id: '22222222-2222-4222-8222-222222222222',
  library_id: '11111111-1111-4111-8111-111111111111',
  platform: 'tiktok', platform_id: '1', format: 'short', url: 'https://www.tiktok.com/@a/video/1',
};

describe('SavePayloadSchema', () => {
  it('accepts a minimal save', () => expect(SavePayloadSchema.parse(base)).toMatchObject(base));
  it('rejects a non-http url and a bad platform', () => {
    expect(() => SavePayloadSchema.parse({ ...base, url: 'javascript:alert(1)' })).toThrow();
    expect(() => SavePayloadSchema.parse({ ...base, platform: 'myspace' })).toThrow();
  });
  it('rejects negative counts and overly long tags', () => {
    expect(() => SavePayloadSchema.parse({ ...base, stats: { views: -1 } })).toThrow();
    expect(() => SavePayloadSchema.parse({ ...base, tags: [{ kind: 'hook', name: 'x'.repeat(61) }] })).toThrow();
  });
});

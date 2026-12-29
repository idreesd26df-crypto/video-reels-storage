import { describe, expect, it } from 'vitest';
import { alertOffer } from '../src/lib/phone';

const phone = { ready: true, supported: true, ios: false, installed: false, on: false };
describe('0.13.1 task alerts on the Work page', () => {
  it('offers a button where alerts can work, and stops once they are on', () => {
    expect(alertOffer(phone)).toBe('button');
    expect(alertOffer({ ...phone, on: true })).toBeNull();
  });
  it('says how to add the app on iPhone in Safari, and shows the button in the Home Screen app', () => {
    expect(alertOffer({ ...phone, supported: false, ios: true })).toBe('install');
    expect(alertOffer({ ...phone, ios: true, installed: true })).toBe('button');
  });
  it('offers nothing before the server has alert keys, or in a browser without alerts', () => {
    expect(alertOffer({ ...phone, ready: false })).toBeNull();
    expect(alertOffer({ ...phone, supported: false })).toBeNull();
  });
});

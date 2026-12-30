// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { handOver, isConnectCode, rememberConnect, takeRememberedConnect } from '../src/lib/connect-phone';

const KEY = 'vlk_' + 'a1'.repeat(24), CODE = '0123456789abcdef'.repeat(2);
const rpc = vi.fn(async () => ({ data: KEY, error: null }));
vi.mock('../src/lib/client', () => ({ sb: () => ({ rpc }) }));
vi.mock('../src/lib/session', () => ({ useSession: () => ({ library: { name: 'Made Up' }, email: 'alex@example.com' }) }));
const { ConnectPhonePage } = await import('../src/pages/ConnectPhone');
const { ToastProvider } = await import('../src/ui/kit');
const as = (agent: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let el: HTMLElement, root: Root;
const show = (code: string) => act(() => root.render(<ToastProvider><ConnectPhonePage code={code} /></ToastProvider>));
const button = () => el.querySelector('button.btn-primary') as HTMLButtonElement | null;
beforeEach(() => { rpc.mockClear(); sessionStorage.clear(); el = document.createElement('div'); root = createRoot(el); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

describe('Connect this phone', () => {
  it('hands the key to our own app only, by its name', () => {
    expect(handOver(KEY, CODE)).toBe(`intent://connect#Intent;scheme=videolibrary;package=app.videolibrary.saver;S.code=${CODE};S.key=${KEY};end`);
  });
  it('takes only a code the app makes, so a link cannot add parts of its own', () => {
    for (const bad of [undefined, null, '', 'abc', CODE + ';package=evil', CODE.toUpperCase(), CODE + '0']) expect(isConnectCode(bad)).toBe(false);
    expect(isConnectCode(CODE)).toBe(true);
    rememberConnect('x;package=evil'); expect(takeRememberedConnect()).toBeNull();
    rememberConnect(CODE); expect(takeRememberedConnect()).toBe(CODE); expect(takeRememberedConnect()).toBeNull();
  });
  it('makes no key until Connect is pressed, and one key for two presses', async () => {
    as('Mozilla/5.0 (Linux; Android 14)');
    show(CODE);
    expect(el.textContent).toContain('alex@example.com');
    expect(rpc).not.toHaveBeenCalled();
    await act(async () => button()!.click());
    expect(el.textContent).toContain('press Connect again');
    await act(async () => button()!.click());
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('offers nothing on a computer or without a code', () => {
    as('Mozilla/5.0 (Windows NT 10.0)');
    show(CODE); expect(button()).toBeNull();
    as('Mozilla/5.0 (Linux; Android 14)');
    show('nope'); expect(button()).toBeNull();
  });
});

// "Connect this phone" (0.19.0): the Android app opens #/connect-phone/<code>; this page hands it a new save key.
/** The one-time code the app made. */
export const isConnectCode = (s: string | undefined | null): s is string => /^[0-9a-f]{32}$/.test(s ?? '');

/** Android gives this only to our own app on this phone (it is named in the link); the app takes it only with its own code. */
export const handOver = (key: string, code: string) => `intent://connect#Intent;scheme=videolibrary;package=app.videolibrary.saver;S.code=${code};S.key=${key};end`;

// Google's sign-in comes back without the #/… part
const PENDING = 'vl-connect-phone';
export function rememberConnect(code: string | undefined) { if (isConnectCode(code)) sessionStorage.setItem(PENDING, code); }
export function takeRememberedConnect(): string | null { const c = sessionStorage.getItem(PENDING); sessionStorage.removeItem(PENDING); return isConnectCode(c) ? c : null; }

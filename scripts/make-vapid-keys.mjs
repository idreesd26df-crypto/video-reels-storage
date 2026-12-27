// Makes the key pair the server uses to send push alerts (Web Push "VAPID" keys). Run once: node scripts/make-vapid-keys.mjs
import { generateKeyPairSync } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pub = publicKey.export({ format: 'jwk' }); const priv = privateKey.export({ format: 'jwk' });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]).toString('base64url');
console.log(`npx supabase secrets set VAPID_PUBLIC_KEY=${raw} VAPID_PRIVATE_KEY=${priv.d} VAPID_SUBJECT=mailto:YOUR-EMAIL`);

#!/usr/bin/env node
// Enrols a throwaway software-key test device and writes freshly signed event.json, event2.json and tampered.json.
// Copy next to depin.mjs. Local or test deployments only; the key exists only in this process.
// Usage: OWNER_TOKEN_FILE=... OPERATOR_TOKEN_FILE=... node make-events.mjs http://127.0.0.1:3024/api/v1/depin <network> <out-dir>
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { enrolmentBytes, signedBytes } from './depin.mjs';

const [base, network, out] = process.argv.slice(2);
const { OWNER_TOKEN_FILE, OPERATOR_TOKEN_FILE } = process.env;
if (!out || !OWNER_TOKEN_FILE || !OPERATOR_TOKEN_FILE) { console.error('usage: OWNER_TOKEN_FILE=.. OPERATOR_TOKEN_FILE=.. make-events.mjs <base-url> <network> <out-dir>'); process.exit(2); }
const token = (f) => readFileSync(f, 'utf8').trim();
async function post(path, tokenFile, body) {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token(tokenFile)}` }, body: JSON.stringify(body) });
  if (!res.ok) { console.error(`FAIL ${path}: HTTP ${res.status}`); process.exit(1); }
  return res.json();
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const deviceId = `smoke-${randomUUID()}`;
const { challengeId, challenge, owner } = await post('/devices/challenges', OWNER_TOKEN_FILE, { deviceId });
await post('/devices', OWNER_TOKEN_FILE, {
  deviceId, publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }), challengeId,
  signature: sign(null, enrolmentBytes({ network, deviceId, owner, challengeId, challenge }), privateKey).toString('base64'),
});
await post(`/devices/${deviceId}/activation`, OPERATOR_TOKEN_FILE, {});
mkdirSync(out, { recursive: true });
const write = (name, e) => writeFileSync(join(out, name), `${JSON.stringify({ ...e, payload: e.payload.toString('base64') })}\n`);
const event = (seq) => {
  const e = { network, deviceId, seq, timestampMs: Date.now(), payload: Buffer.from(`{"reading":${seq}}`) };
  return { ...e, signature: sign(null, signedBytes(e), privateKey).toString('base64') };
};
write('event.json', event(1));
write('event2.json', event(2));
write('tampered.json', { ...event(3), payload: Buffer.from('tampered') });
console.log(`wrote event.json, event2.json, tampered.json for ${deviceId}`);

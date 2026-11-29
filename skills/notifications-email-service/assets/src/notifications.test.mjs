import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { handleUnsubscribe, makeToken, readToken, unsubscribeHeaders } from './unsubscribe.mjs';
import { verifyBasic, verifySns, verifySvix } from './verify-webhook.mjs';

const secret = `whsec_${Buffer.from('k'.repeat(32)).toString('base64')}`;
const body = Buffer.from('{"type":"email.bounced","data":{"email_id":"1"}}');
const sign = (b, id, ts, key = 'k'.repeat(32)) => 'v1,' + createHmac('sha256', key).update(`${id}.${ts}.`).update(b).digest('base64');
const now = Date.now();
const ts = String(Math.floor(now / 1000));
const headers = (over = {}) => ({ 'svix-id': 'm1', 'svix-timestamp': ts, 'svix-signature': sign(body, 'm1', ts), ...over });

test('svix: authentic passes', () => assert.equal(verifySvix({ rawBody: body, headers: headers(), secret, now }), true));
test('svix: tampered, replayed, re-labelled, wrong key, unsigned all fail', () => {
  const old = String(Number(ts) - 3600);
  const bad = [
    { rawBody: Buffer.from(body.toString().replace('bounced', 'deliverd')), headers: headers() }, // correctly signed, then one field changed
    { rawBody: body, headers: headers({ 'svix-id': 'm2' }) },
    { rawBody: body, headers: headers({ 'svix-timestamp': old, 'svix-signature': sign(body, 'm1', old) }) },
    { rawBody: body, headers: headers({ 'svix-signature': sign(body, 'm1', ts, 'x'.repeat(32)) }) },
    { rawBody: body, headers: headers({ 'svix-signature': sign(body, 'm1', ts).replace('v1,', 'v0,') }) },
    { rawBody: body, headers: headers({ 'svix-signature': '' }) },
    { rawBody: body, headers: {} },
    { rawBody: JSON.parse(body), headers: headers() },
  ];
  for (const b of bad) assert.equal(verifySvix({ ...b, secret, now }), false);
  assert.equal(verifySvix({ rawBody: body, headers: headers(), secret: '', now }), false);
});
test('basic auth', () => {
  const password = 'p'.repeat(24);
  const h = (v) => ({ authorization: 'Basic ' + Buffer.from(v).toString('base64') });
  assert.equal(verifyBasic({ headers: h(`u:${password}`), user: 'u', password }), true);
  for (const x of [h('u:wrong'), {}, h(`u:${password}x`)]) assert.equal(verifyBasic({ headers: x, user: 'u', password }), false);
  assert.equal(verifyBasic({ headers: h('u:'), user: 'u', password: '' }), false);
});
test('sns: topic, host, version, signature', async () => {
  const m = { TopicArn: 'arn:t', SignatureVersion: '2', SigningCertURL: 'https://sns.eu-west-1.amazonaws.com/x.pem' };
  const run = (over, validate = async () => {}) => verifySns({ message: { ...m, ...over }, expectedTopicArn: 'arn:t', validate });
  assert.equal(await run({}), true);
  for (const o of [{ TopicArn: 'arn:evil' }, { SignatureVersion: '1' }, { SigningCertURL: 'https://evil.example/x.pem' }, { SigningCertURL: 'https://sns.eu-west-1.amazonaws.com.evil.example/x' }, { SigningCertURL: 'http://sns.eu-west-1.amazonaws.com/x' }, { SigningCertURL: undefined }]) assert.equal(await run(o), false);
  assert.equal(await run({}, async () => { throw new Error('bad signature'); }), false);
});

const s = 's'.repeat(32);
const token = makeToken({ tenantId: 't', recipientId: 'r', category: 'digest' }, s);
const hit = async (method, t, b) => { const calls = []; const r = await handleUnsubscribe({ method, url: `/api/v1/unsubscribe?t=${t}`, body: b }, { secrets: [s], suppress: async (w) => calls.push(w) }); return { r, calls }; };
test('unsubscribe: one click, urlencoded and multipart, no redirect', async () => {
  for (const b of ['List-Unsubscribe=One-Click', '--x\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--x--\r\n']) {
    const { r, calls } = await hit('POST', token, b);
    assert.equal(r.status, 200);
    assert.deepEqual(calls, [{ tenantId: 't', recipientId: 'r', category: 'digest' }]);
  }
});
test('unsubscribe: GET shows a button and changes nothing', async () => { const { r, calls } = await hit('GET', token); assert.equal(r.status, 200); assert.equal(calls.length, 0); });
test('unsubscribe: forged and wrong requests change nothing', async () => {
  const forged = Buffer.from('["t","victim","digest"]').toString('base64url') + '.' + token.split('.')[1];
  for (const [m, t, b] of [['POST', forged, 'List-Unsubscribe=One-Click'], ['POST', token, ''], ['POST', token, 'xList-Unsubscribe=One-Clickx'], ['POST', 'a.b.c', 'List-Unsubscribe=One-Click'], ['HEAD', token, '']]) {
    const { r, calls } = await hit(m, t, b);
    assert.ok(r.status >= 400); assert.equal(calls.length, 0);
  }
});
test('unsubscribe: rotation, weak secret, https only', () => {
  assert.ok(readToken(token, ['n'.repeat(32), s]));
  assert.equal(readToken(token, ['n'.repeat(32)]), null);
  assert.throws(() => makeToken({ tenantId: 't', recipientId: 'r', category: 'c' }, 'short'));
  assert.throws(() => unsubscribeHeaders('http://x.example', token));
});
test('unsubscribe link uses the API prefix', () => {
  const h = unsubscribeHeaders('https://mail.example', token)['List-Unsubscribe'];
  assert.match(h, /^<https:\/\/mail\.example\/api\/v1\/unsubscribe\?t=/);
});

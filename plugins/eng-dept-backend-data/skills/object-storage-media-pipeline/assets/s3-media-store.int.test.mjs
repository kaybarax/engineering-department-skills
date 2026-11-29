// Needs S3_* pointing at a disposable bucket whose lifecycle rules are already set.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CopyObjectCommand, GetBucketCorsCommand, GetBucketLifecycleConfigurationCommand, HeadObjectCommand, PutObjectCommand,
} from '@aws-sdk/client-s3';
import { createMediaStore, createS3Client, MEDIA_PREFIX, PENDING_PREFIX, PUBLIC_PREFIX } from './s3-media-store.mjs';

const s3 = createS3Client();
const bucket = process.env.S3_BUCKET;
const store = createMediaStore(s3, { bucket, maxBytes: 10_000 });
const png = Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
  Buffer.alloc(200),
]);
const request = { tenantId: 't1', mimeType: 'image/png', sizeBytes: png.length };
const put = (upload, body, headers = upload.headers) => fetch(upload.uploadUrl, { method: 'PUT', headers, body });
const rejectsWith = (code) => ({ code });

test('upload, confirm, download', async () => {
  const upload = await store.createUpload(request);
  assert.equal((await put(upload, png)).status, 200);
  const media = await store.confirmUpload({ ...request, uploadId: upload.uploadId });
  assert.ok(media.key.startsWith(MEDIA_PREFIX));
  const got = await fetch(await store.downloadUrl(media.key));
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), png);
  await assert.rejects(store.confirmUpload({ ...request, uploadId: upload.uploadId }), rejectsWith('NOT_UPLOADED'));
});
test('private media is never cacheable by a shared cache, and private is the default', async () => {
  for (const visibility of [undefined, 'private']) {
    const upload = await store.createUpload(request);
    await put(upload, png);
    const media = await store.confirmUpload({ ...request, uploadId: upload.uploadId, visibility });
    assert.ok(media.key.startsWith(MEDIA_PREFIX));
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: media.key }));
    assert.equal(head.CacheControl, 'private, no-store');
    const got = await fetch(await store.downloadUrl(media.key));
    assert.doesNotMatch(got.headers.get('cache-control') ?? '', /public|immutable/);
  }
});
test('public media is asked for, goes to its own prefix, and may be cached', async () => {
  const upload = await store.createUpload(request);
  await put(upload, png);
  const media = await store.confirmUpload({ ...request, uploadId: upload.uploadId, visibility: 'public' });
  assert.ok(media.key.startsWith(PUBLIC_PREFIX) && !PUBLIC_PREFIX.startsWith(MEDIA_PREFIX));
  assert.match((await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: media.key }))).CacheControl, /^public, max-age=31536000, immutable$/);
  assert.equal((await fetch(await store.downloadUrl(media.key))).status, 200);
});
test('unknown visibility and other prefixes are refused', async () => {
  const upload = await store.createUpload(request);
  await put(upload, png);
  for (const visibility of ['Public', '', null, 'toString']) await assert.rejects(store.confirmUpload({ ...request, uploadId: upload.uploadId, visibility }), rejectsWith('INVALID_VISIBILITY'));
  for (const key of ['pending/t1/x', 'x', '../media/x', '']) assert.throws(() => store.downloadUrl(key), rejectsWith('INVALID_KEY'));
});
test('presign refuses bad type, size and tenant', async () => {
  await assert.rejects(store.createUpload({ ...request, mimeType: 'text/html' }), rejectsWith('TYPE_NOT_ALLOWED'));
  await assert.rejects(store.createUpload({ ...request, mimeType: 'image/svg+xml' }), rejectsWith('TYPE_NOT_ALLOWED'));
  await assert.rejects(store.createUpload({ ...request, sizeBytes: 10_001 }), rejectsWith('SIZE_NOT_ALLOWED'));
  await assert.rejects(store.createUpload({ ...request, tenantId: '../t2' }), rejectsWith('INVALID_TENANT'));
});
test('another tenant cannot confirm the upload', async () => {
  const upload = await store.createUpload(request);
  await put(upload, png);
  await assert.rejects(store.confirmUpload({ ...request, tenantId: 't2', uploadId: upload.uploadId }), rejectsWith('NOT_UPLOADED'));
});
test('confirm rejects a wrong size however it got there', async () => {
  const upload = await store.createUpload(request);
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${PENDING_PREFIX}t1/${upload.uploadId}`, Body: Buffer.concat([png, png]), ContentType: 'image/png' }));
  await assert.rejects(store.confirmUpload({ ...request, uploadId: upload.uploadId }), rejectsWith('SIZE_MISMATCH'));
});
test('confirm rejects content that is not the declared type', async () => {
  const body = Buffer.from('<script>alert(1)</script>');
  const fake = { ...request, sizeBytes: body.length };
  const upload = await store.createUpload(fake);
  assert.equal((await put(upload, body)).status, 200);
  await assert.rejects(store.confirmUpload({ ...fake, uploadId: upload.uploadId }), rejectsWith('CONTENT_MISMATCH'));
});
test('a different content-type breaks the signature', async () => {
  const upload = await store.createUpload(request);
  assert.equal((await put(upload, png, { 'content-type': 'text/html' })).status, 403);
});
test('provider enforces CopySourceIfMatch (the swap protection)', async () => {
  const Key = `${PENDING_PREFIX}t1/swap`;
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: png }));
  await assert.rejects(
    s3.send(new CopyObjectCommand({ Bucket: bucket, Key: `${MEDIA_PREFIX}t1/swap`, CopySource: `${bucket}/${Key}`, CopySourceIfMatch: '"0123456789abcdef0123456789abcdef"' })),
    (error) => error.$metadata.httpStatusCode === 412,
  );
  await assert.rejects(s3.send(new HeadObjectCommand({ Bucket: bucket, Key: `${MEDIA_PREFIX}t1/swap` })));
});
test('the live lifecycle rule covers pending/ and nothing confirmed', async () => {
  const { Rules } = await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
  const expiring = Rules.filter((r) => r.Status === 'Enabled' && r.Expiration).map((r) => r.Filter?.Prefix ?? '');
  assert.deepEqual(expiring, [PENDING_PREFIX]);
  const file = JSON.parse(readFileSync(new URL('./lifecycle.json', import.meta.url)));
  assert.equal(file.Rules.find((r) => r.Expiration).Filter.Prefix, PENDING_PREFIX);
});
test('CORS names explicit origins', async () => {
  const { CORSRules } = await s3.send(new GetBucketCorsCommand({ Bucket: bucket }));
  assert.ok(CORSRules.length > 0 && CORSRules.every((r) => !r.AllowedOrigins.includes('*')));
});

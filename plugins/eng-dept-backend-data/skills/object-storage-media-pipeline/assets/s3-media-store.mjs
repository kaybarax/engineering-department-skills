// Two-phase upload: the client writes to pending/, the server validates and copies to media/ (private) or public/.
// The client never holds a write URL for either, so a confirmed object cannot be swapped.
// PENDING_PREFIX must equal the prefix in lifecycle.json.
import { randomUUID } from 'node:crypto';
import {
  CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { fileTypeFromBuffer } from 'file-type';

export const PENDING_PREFIX = 'pending/';
export const MEDIA_PREFIX = 'media/';
/** Separate, so a CDN origin identity can read public objects and nothing else. */
export const PUBLIC_PREFIX = 'public/';
// A shared cache that keeps a private object serves it to people who were never authorised.
const VISIBILITY = {
  private: { prefix: MEDIA_PREFIX, cacheControl: 'private, no-store' },
  public: { prefix: PUBLIC_PREFIX, cacheControl: 'public, max-age=31536000, immutable' },
};
/** MIME -> extension. No SVG or HTML: both can carry script. */
export const ALLOWED_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export class UploadRejected extends Error {
  constructor(code) { super(code); this.name = 'UploadRejected'; this.code = code; }
}

export function createS3Client(env = process.env) {
  for (const name of ['S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']) {
    if (!env[name]) throw new Error(`${name} is required`);
  }
  return new S3Client({
    endpoint: env.S3_ENDPOINT || undefined,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    // The default adds a checksum of the empty presign body to the URL, which breaks the real upload.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export function createMediaStore(s3, { bucket, maxBytes, ttlSec = 300 }) {
  const target = (Key) => ({ Bucket: bucket, Key });
  const checkTenant = (tenantId) => { if (!SAFE_ID.test(tenantId)) throw new UploadRejected('INVALID_TENANT'); };

  return {
    /** Store the result in a `pending` row with the tenant, type and size before returning it. */
    async createUpload({ tenantId, mimeType, sizeBytes }) {
      checkTenant(tenantId);
      if (!Object.hasOwn(ALLOWED_TYPES, mimeType)) throw new UploadRejected('TYPE_NOT_ALLOWED');
      if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxBytes) throw new UploadRejected('SIZE_NOT_ALLOWED');
      const uploadId = randomUUID();
      const uploadUrl = await getSignedUrl(
        s3,
        new PutObjectCommand({ ...target(`${PENDING_PREFIX}${tenantId}/${uploadId}`), ContentType: mimeType, ContentLength: sizeBytes }),
        { expiresIn: ttlSec, signableHeaders: new Set(['content-type', 'content-length', 'host']) },
      );
      return { uploadId, uploadUrl, headers: { 'content-type': mimeType } };
    },

    /** Mandatory. The signed size and type are a courtesy; this is the control. Take the arguments from the pending row. */
    async confirmUpload({ tenantId, uploadId, mimeType, sizeBytes, visibility = 'private' }) {
      checkTenant(tenantId);
      if (!Object.hasOwn(VISIBILITY, visibility)) throw new UploadRejected('INVALID_VISIBILITY');
      const { prefix, cacheControl } = VISIBILITY[visibility];
      if (!SAFE_ID.test(uploadId)) throw new UploadRejected('INVALID_UPLOAD');
      const source = target(`${PENDING_PREFIX}${tenantId}/${uploadId}`);
      const reject = async (code) => {
        await s3.send(new DeleteObjectCommand(source));
        throw new UploadRejected(code);
      };
      let head;
      try {
        head = await s3.send(new HeadObjectCommand(source));
      } catch (error) {
        if (error.$metadata?.httpStatusCode === 404) throw new UploadRejected('NOT_UPLOADED');
        throw error;
      }
      if (head.ContentLength !== sizeBytes || head.ContentLength > maxBytes) return reject('SIZE_MISMATCH');
      const first = await s3.send(new GetObjectCommand({ ...source, Range: 'bytes=0-4099', IfMatch: head.ETag }));
      const detected = await fileTypeFromBuffer(await first.Body.transformToByteArray());
      if (detected?.mime !== mimeType || !Object.hasOwn(ALLOWED_TYPES, mimeType)) return reject('CONTENT_MISMATCH');
      const key = `${prefix}${tenantId}/${uploadId}.${ALLOWED_TYPES[mimeType]}`;
      await s3.send(new CopyObjectCommand({
        ...target(key),
        CopySource: `${bucket}/${source.Key}`,
        CopySourceIfMatch: head.ETag, // fails if the client re-uploaded after the checks above
        MetadataDirective: 'REPLACE',
        ContentType: mimeType,
        CacheControl: cacheControl,
      }));
      await s3.send(new DeleteObjectCommand(source));
      return { key, sizeBytes, mimeType };
    },

    downloadUrl(key) {
      if (!key.startsWith(MEDIA_PREFIX) && !key.startsWith(PUBLIC_PREFIX)) throw new UploadRejected('INVALID_KEY');
      return getSignedUrl(s3, new GetObjectCommand(target(key)), { expiresIn: ttlSec });
    },

    /** For GET /health/ready. */
    async isReady(timeoutMs = 2_000) {
      try {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(timeoutMs) });
        return true;
      } catch { return false; }
    },
  };
}

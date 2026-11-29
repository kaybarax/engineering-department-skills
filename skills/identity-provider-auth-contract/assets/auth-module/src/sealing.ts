import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

/** `purpose` is bound to the ciphertext, so a value sealed for one use cannot be used for another. */
export function createSealing(key: Uint8Array) {
  const derive = (label: string) => Buffer.from(hkdfSync('sha256', key, new Uint8Array(), `auth-module/${label}`, 32));
  const encryption = derive('seal');
  const signing = derive('handle');
  const mac = (text: string) => createHmac('sha256', signing).update(text).digest();

  return {
    seal(purpose: string, value: unknown): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryption, iv).setAAD(Buffer.from(purpose));
      const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
    },
    /** Returns null for anything that was not sealed by this key for this purpose. */
    open<T>(purpose: string, sealed: string): T | null {
      const raw = Buffer.from(sealed, 'base64url');
      if (raw.byteLength < 29) return null;
      try {
        const decipher = createDecipheriv('aes-256-gcm', encryption, raw.subarray(0, 12), { authTagLength: 16 });
        decipher.setAAD(Buffer.from(purpose)).setAuthTag(raw.subarray(12, 28));
        return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as T;
      } catch {
        return null;
      }
    },
    /** Session cookie value: id, generation and a signature over both. */
    handle: (id: string, generation: number): string => `${id}.${generation}.${mac(`${id}.${generation}`).toString('base64url')}`,
    parseHandle(value: string | undefined): { id: string; generation: number } | null {
      const match = /^([A-Za-z0-9_-]{32})\.(\d{1,9})\.([A-Za-z0-9_-]{43})$/.exec(value ?? '');
      if (!match) return null;
      const [, id, generation, signature] = match as unknown as [string, string, string, string];
      const given = Buffer.from(signature, 'base64url');
      const wanted = mac(`${id}.${generation}`);
      return given.byteLength === wanted.byteLength && timingSafeEqual(given, wanted) ? { id, generation: Number(generation) } : null;
    },
  };
}

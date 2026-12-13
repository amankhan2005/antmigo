// Development storage: files in a git-ignored folder, served by GET /files/:token.
// The token is an HMAC-signed, expiring description of one file and the admin who asked for it.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { addSeconds } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { hmacHex, safeEqualHex } from '../../lib/hash.js';

const SAFE_KEY = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.[a-z0-9]+$/i;
const PURPOSE = 'signed-file-url';

const invalidLink = () => new AppError(403, 'FILE_LINK_INVALID', 'This link is not valid.');

/**
 * @param {{ dir: string, baseUrl: string, secret: string, ttlSeconds: number, clock: import('../../lib/clock.js').Clock }} options
 * @returns {import('./index.js').StorageProvider}
 */
export function createLocalStorage({ dir, baseUrl, secret, ttlSeconds, clock }) {
  const root = path.resolve(dir);

  function filePath(key) {
    if (!SAFE_KEY.test(key)) throw new Error('Unsafe storage key');
    const resolved = path.resolve(root, key);
    if (!resolved.startsWith(root + path.sep)) throw new Error('Unsafe storage key');
    return resolved;
  }

  return {
    async put(key, data) {
      const target = filePath(key);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, data, { mode: 0o600, flag: 'wx' });
    },

    async delete(key) {
      await rm(filePath(key), { force: true });
    },

    getSignedUrl(key, { contentType, context }) {
      filePath(key);
      const expiresAt = addSeconds(clock.now(), ttlSeconds);
      const payload = Buffer.from(
        JSON.stringify({ k: key, t: contentType, c: context, e: Math.floor(expiresAt.getTime() / 1000) }),
      ).toString('base64url');
      const token = `${payload}.${hmacHex(secret, PURPOSE, payload)}`;
      return { url: `${baseUrl}/files/${token}`, expiresAt };
    },

    async openSigned(token) {
      const [payload, signature, extra] = String(token).split('.');
      if (!payload || !signature || extra !== undefined) throw invalidLink();
      if (!safeEqualHex(signature, hmacHex(secret, PURPOSE, payload))) throw invalidLink();

      let claims;
      try {
        claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      } catch {
        throw invalidLink();
      }
      if (claims.e * 1000 <= clock.now().getTime()) {
        throw new AppError(410, 'FILE_LINK_EXPIRED', 'This link has expired. Open the document again from the admin panel.');
      }

      let data;
      try {
        data = await readFile(filePath(claims.k));
      } catch (err) {
        if (err.code === 'ENOENT') throw new AppError(404, 'FILE_NOT_FOUND', 'This document no longer exists.');
        throw err;
      }
      return { data, contentType: claims.t, context: claims.c };
    },
  };
}

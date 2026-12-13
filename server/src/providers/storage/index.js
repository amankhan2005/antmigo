import { createLocalStorage } from './local.js';

/**
 * Private file storage. Files are never public: they are read only through short-lived signed links.
 *
 * @typedef {object} SignedFileContext  Who asked for the link and what for (recorded when the file is opened).
 * @property {string} adminId
 * @property {string} helperId
 * @property {string} kind
 *
 * @typedef {object} StorageProvider
 * @property {(key: string, data: Buffer, meta: { contentType: string }) => Promise<void>} put
 * @property {(key: string) => Promise<void>} delete  Does nothing if the file is already gone.
 * @property {(key: string, options: { contentType: string, context: SignedFileContext }) =>
 *   { url: string, expiresAt: Date }} getSignedUrl
 * @property {((token: string) => Promise<{ data: Buffer, contentType: string, context: SignedFileContext }>) | undefined} openSigned
 *   Only for providers that serve files through this API (local). Cloud providers sign their own URLs.
 */

/**
 * @param {ReturnType<import('../../config.js').loadConfig>} config
 * @param {import('../../lib/clock.js').Clock} clock
 * @returns {StorageProvider}
 */
export function createStorageProvider(config, clock) {
  switch (config.storageProvider) {
    case 'local':
      return createLocalStorage({
        dir: config.uploadsDir,
        baseUrl: config.publicApiUrl,
        secret: config.hashSecret,
        ttlSeconds: config.signedUrlTtlSeconds,
        clock,
      });
    default:
      throw new Error(`Unknown storage provider: ${config.storageProvider}`);
  }
}

import { Router } from 'express';

/**
 * Serves signed document links (local storage only). The token is the credential, so the request
 * logger redacts it (see redactUrl in logger.js).
 */
export function createFilesRouter({ onboarding }) {
  const router = Router();

  router.get('/:token', async (req, res) => {
    const file = await onboarding.openDocument(req.params.token, { ip: req.ip, userAgent: req.get('user-agent') });
    res.set({
      'Content-Type': file.contentType,
      'Content-Length': String(file.data.length),
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'inline',
      // The admin panel is on another port/subdomain of the same site; let it show the image.
      'Cross-Origin-Resource-Policy': 'same-site',
      'Referrer-Policy': 'no-referrer',
    });
    res.end(file.data);
  });

  return router;
}

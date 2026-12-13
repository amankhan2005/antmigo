import { Router } from 'express';
import { ROLES } from '@antmigo/shared/constants';
import { helperApplicationSchema } from '@antmigo/shared/schemas/helper';
import { requireRole } from '../../middleware/auth.js';
import { singleFile } from '../../middleware/upload.js';
import { validateBody } from '../../middleware/validate.js';
import { helperApplicationView } from './views.js';

/**
 * Helper sign-up, for the signed-in helper. Mounted at /helpers behind requireAuth.
 */
export function createHelperRouter({ onboarding }) {
  const router = Router();
  router.use(requireRole(ROLES.HELPER));

  router.get('/me/application', async (req, res) => {
    res.json({ application: helperApplicationView(await onboarding.loadHelper(req.auth.userId)) });
  });

  // Check sign-up is open before reading a 5 MB body.
  router.put(
    '/me/documents/:kind',
    (_req, _res, next) => {
      onboarding.assertSignupOpen();
      next();
    },
    singleFile,
    async (req, res) => {
      const helper = await onboarding.uploadDocument(req.auth.userId, req.params.kind, req.file, req.body?.idType);
      res.json({ application: helperApplicationView(helper) });
    },
  );

  router.post('/apply', validateBody(helperApplicationSchema), async (req, res) => {
    const helper = await onboarding.apply(req.auth.userId, req.body);
    res.status(201).json({ application: helperApplicationView(helper) });
  });

  return router;
}

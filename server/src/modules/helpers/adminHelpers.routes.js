import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { APPLICATION_STAGE, ROLES } from '@antmigo/shared/constants';
import { verifyHelperSchema } from '@antmigo/shared/schemas/helper';
import { badRequest, notFound } from '../../lib/errors.js';
import { requireRole } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { adminHelperDetail, adminHelperSummary } from './views.js';

const listQuerySchema = z.object({
  stage: z.enum(Object.values(APPLICATION_STAGE)).default(APPLICATION_STAGE.UNDER_REVIEW),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const helperId = (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFound('HELPER_NOT_FOUND', 'Helper not found');
  return req.params.id;
};

/**
 * Admin verification queue. Mounted at /admin/helpers behind requireAuth.
 */
export function createAdminHelpersRouter({ onboarding }) {
  const router = Router();
  router.use(requireRole(ROLES.ADMIN));

  router.get('/', async (req, res) => {
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success) throw badRequest('VALIDATION_ERROR', 'Invalid filter', { details: query.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const { items, total } = await onboarding.listForAdmin(query.data);
    res.json({ items: items.map(adminHelperSummary), total, page: query.data.page, limit: query.data.limit });
  });

  router.get('/:id', async (req, res) => {
    res.json({ helper: adminHelperDetail(await onboarding.loadHelper(helperId(req))) });
  });

  router.post('/:id/documents/:kind/view', async (req, res) => {
    const link = await onboarding.issueDocumentLink({
      adminId: req.auth.userId,
      helperId: helperId(req),
      kind: req.params.kind,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.set('Cache-Control', 'no-store');
    res.json(link);
  });

  router.post('/:id/verify', validateBody(verifyHelperSchema), async (req, res) => {
    const helper = await onboarding.decide({ adminId: req.auth.userId, helperId: helperId(req), ...req.body });
    res.json({ helper: adminHelperDetail(helper) });
  });

  return router;
}

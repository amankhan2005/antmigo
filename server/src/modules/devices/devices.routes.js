import { Router } from 'express';
import { APP_ROLES } from '@antmigo/shared/constants';
import { deviceTokenSchema } from '@antmigo/shared/schemas/helper';
import { requireRole } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { DeviceToken } from '../../models/DeviceToken.js';

/**
 * Register this install's push token. A token moves to whoever registered it last.
 * Mounted at /me/devices behind requireAuth.
 */
export function createDevicesRouter({ clock }) {
  const router = Router();
  router.use(requireRole(...APP_ROLES));

  router.post('/', validateBody(deviceTokenSchema), async (req, res) => {
    const { token, platform } = req.body;
    await DeviceToken.updateOne(
      { token },
      { $set: { userId: req.auth.userId, role: req.auth.role, platform, lastSeenAt: clock.now() } },
      { upsert: true },
    );
    res.status(204).end();
  });

  return router;
}

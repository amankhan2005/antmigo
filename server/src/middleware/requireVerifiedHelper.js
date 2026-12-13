// For task routes (Phase 3): only verified helpers get past this. Pending helpers see only "Under review".
import { HELPER_VERIFICATION_STATUS, ROLES } from '@antmigo/shared/constants';
import { forbidden } from '../lib/errors.js';
import { Helper } from '../models/Helper.js';

export async function requireVerifiedHelper(req, _res, next) {
  if (req.auth?.role !== ROLES.HELPER) return next(forbidden());
  const helper = await Helper.findById(req.auth.userId, { verificationStatus: 1 }).lean();
  if (helper?.verificationStatus !== HELPER_VERIFICATION_STATUS.VERIFIED) {
    return next(forbidden('HELPER_NOT_VERIFIED', 'Your account is under review.'));
  }
  next();
}

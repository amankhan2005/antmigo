// Business constants shared by the server and all apps.
// Money is always integer paise (₹1 = 100 paise).

export const ROLES = Object.freeze({
  CUSTOMER: 'customer',
  HELPER: 'helper',
  ADMIN: 'admin',
});

/** Roles that sign in through the mobile apps (SMS OTP or Google). */
export const APP_ROLES = Object.freeze([ROLES.CUSTOMER, ROLES.HELPER]);

export const TASK_STATUS = Object.freeze({
  REQUESTED: 'requested',
  ASSIGNED: 'assigned',
  ACCEPTED: 'accepted',
  EN_ROUTE: 'en_route',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  BILLED: 'billed',
  PAID: 'paid',
  SETTLED: 'settled',
  CANCELLED_BY_CUSTOMER: 'cancelled_by_customer',
  CANCELLED_BY_ADMIN: 'cancelled_by_admin',
  DISPUTED: 'disputed',
});

export const HELPER_VERIFICATION_STATUS = Object.freeze({
  PENDING: 'pending',
  VERIFIED: 'verified',
  REJECTED: 'rejected',
});

export const HELPER_STATUS = Object.freeze({
  ACTIVE: 'active',
  BLOCKED: 'blocked',
  OFF: 'off',
});

export const RATE_UNIT = Object.freeze({
  HOUR: 'hour',
  HALF_HOUR: 'half_hour',
});

export const BILLING = Object.freeze({
  GRACE_MINUTES: 5,
  BLOCK_MINUTES: 30,
  BOOKING_FEE_PAISE: 29_00,
  PRIORITY_FEE_PAISE: 49_00,
  FREE_ONE_WAY_METERS: 5_000,
  PER_EXTRA_KM_PAISE: 10_00,
  LATE_CANCEL_FEE_PAISE: 29_00,
  FREE_CANCEL_BEFORE_MINUTES: 60,
});

export const LOGIN_OTP = Object.freeze({
  LENGTH: 6,
  TTL_SECONDS: 5 * 60,
  MAX_WRONG_ATTEMPTS: 3,
  LOCK_SECONDS: 60,
  RESEND_AFTER_SECONDS: 30,
  MAX_SENDS_PER_HOUR: 5,
  MAX_SENDS_PER_DAY: 10,
  /** Daily SMS limit resets at midnight in this time zone. */
  DAY_TIME_ZONE: 'Asia/Kolkata',
});

export const TASK_OTP = Object.freeze({
  LENGTH: 4,
  TTL_HOURS: 12,
  MAX_WRONG_ATTEMPTS: 5,
  GEOFENCE_METERS: 200,
});

export const WALLET = Object.freeze({
  BLOCK_BELOW_PAISE: -500_00,
  CASH_DUE_MAX_AGE_HOURS: 24,
});

export const TOKENS = Object.freeze({
  ACCESS_TTL_SECONDS: 15 * 60,
  REFRESH_TTL_DAYS: 30,
  PHONE_VERIFY_TTL_SECONDS: 10 * 60,
});

/** ID documents a helper may upload. Which ones are accepted is set by ALLOWED_ID_TYPES on the server. */
export const ID_TYPES = Object.freeze({
  MASKED_AADHAAR: 'masked_aadhaar',
  VOTER_ID: 'voter_id',
  DRIVING_LICENCE: 'driving_licence',
});
export const ID_TYPE_VALUES = Object.freeze(Object.values(ID_TYPES));

/** Files in a helper application. `id_back` is optional (the masked Aadhaar has both sides on one page). */
export const DOCUMENT_KINDS = Object.freeze({
  SELFIE: 'selfie',
  ID_FRONT: 'id_front',
  ID_BACK: 'id_back',
});
export const DOCUMENT_KIND_VALUES = Object.freeze(Object.values(DOCUMENT_KINDS));
export const REQUIRED_DOCUMENT_KINDS = Object.freeze([DOCUMENT_KINDS.SELFIE, DOCUMENT_KINDS.ID_FRONT]);

export const UPLOADS = Object.freeze({
  MAX_BYTES: 5 * 1024 * 1024,
  IMAGE_TYPES: Object.freeze(['image/jpeg', 'image/png', 'image/webp']),
  PDF_TYPE: 'application/pdf',
});

/**
 * File types accepted for one document. The masked Aadhaar from myAadhaar is a password-protected PDF,
 * so for that ID type we take only a screenshot or photo.
 *
 * @param {string} kind     One of DOCUMENT_KINDS.
 * @param {string} [idType] One of ID_TYPES (for ID documents).
 * @returns {readonly string[]}
 */
export function allowedContentTypes(kind, idType) {
  if (kind === DOCUMENT_KINDS.SELFIE || idType === ID_TYPES.MASKED_AADHAAR) return UPLOADS.IMAGE_TYPES;
  return [...UPLOADS.IMAGE_TYPES, UPLOADS.PDF_TYPE];
}

/** Where a helper is in sign-up, derived from verificationStatus and appliedAt. */
export const APPLICATION_STAGE = Object.freeze({
  NOT_APPLIED: 'not_applied',
  UNDER_REVIEW: 'under_review',
  VERIFIED: 'verified',
  REJECTED: 'rejected',
});

// Request bodies for helper sign-up and admin verification.
import { z } from 'zod';
import { ID_TYPES, ID_TYPE_VALUES } from '../constants.js';
import { DECLARATION, DOCUMENT_CONSENT } from '../copy/helperOnboarding.js';
import { phoneSchema } from './auth.js';

const text = (min, max) => z.string().trim().min(min).max(max);

export const idTypeSchema = z.enum(ID_TYPE_VALUES);

/** Only the last 4 characters of an ID number. A full number is refused by length. */
export const idLast4Schema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4}$/, 'Enter only the last 4 characters of the ID number');

export const upiIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/, 'Enter a valid UPI ID, like name@okbank');

export const helperApplicationSchema = z
  .object({
    name: text(2, 100),
    email: z.email('Enter a valid email address').max(254).transform((value) => value.toLowerCase()),
    address: z.object({
      line: text(5, 300),
      city: text(2, 100),
      pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit PIN code'),
    }),
    emergencyContact: z.object({
      name: text(2, 100),
      relation: text(2, 50),
      phone: phoneSchema,
    }),
    payoutUpi: upiIdSchema,
    idType: idTypeSchema,
    idLast4: idLast4Schema,
    declarationAccepted: z.literal(true, { error: 'Please accept the declaration' }),
    declarationVersion: z.literal(DECLARATION.version, { error: 'Please update the app and accept the latest declaration' }),
    consentAccepted: z.literal(true, { error: 'Please accept the document consent' }),
    consentVersion: z.literal(DOCUMENT_CONSENT.version, { error: 'Please update the app and accept the latest consent' }),
  })
  .superRefine((body, ctx) => {
    // Only when idLast4 is otherwise valid, so a full number gets one clear message, not two.
    if (body.idType === ID_TYPES.MASKED_AADHAAR && /^[A-Z0-9]{4}$/.test(body.idLast4) && !/^\d{4}$/.test(body.idLast4)) {
      ctx.addIssue({ code: 'custom', path: ['idLast4'], message: 'Enter the last 4 digits of your Aadhaar' });
    }
  });

export const verifyHelperSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('verified') }),
  z.object({ decision: z.literal('rejected'), reason: text(5, 500) }),
]);

export const deviceTokenSchema = z.object({
  token: z.string().trim().min(10).max(4096),
  platform: z.enum(['android']),
});

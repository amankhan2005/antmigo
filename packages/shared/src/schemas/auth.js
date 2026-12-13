// Request body schemas for login. The server validates every body with these.
import { z } from 'zod';
import { APP_ROLES, LOGIN_OTP } from '../constants.js';

const INDIAN_MOBILE = /^(?:\+?91|0)?([6-9]\d{9})$/;

/** Indian mobile number, normalised to +91XXXXXXXXXX. Accepts spaces and dashes. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .refine((value) => INDIAN_MOBILE.test(value), { message: 'Enter a valid 10-digit Indian mobile number' })
  .transform((value) => `+91${INDIAN_MOBILE.exec(value)[1]}`);

export const appRoleSchema = z.enum(APP_ROLES);

export const otpSendSchema = z.object({
  phone: phoneSchema,
});

export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(new RegExp(`^\\d{${LOGIN_OTP.LENGTH}}$`), 'Enter the 6-digit code'),
  role: appRoleSchema,
  /** Present when finishing a Google sign-in: links the Google account to this phone. */
  phoneVerifyToken: z.string().min(1).optional(),
});

export const googleSignInSchema = z.object({
  idToken: z.string().min(1),
  role: appRoleSchema,
});

export const adminGoogleSignInSchema = z.object({
  idToken: z.string().min(1),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

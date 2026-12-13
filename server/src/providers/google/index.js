// Verifies Google ID tokens from Google Sign-In on Android and the admin panel.
import { OAuth2Client } from 'google-auth-library';
import { unauthorized } from '../../lib/errors.js';

/**
 * @typedef {object} GoogleIdentity
 * @property {string} sub            Google's stable user id.
 * @property {string | undefined} email
 * @property {boolean} emailVerified
 * @property {string | undefined} name
 *
 * @typedef {{ verify: (idToken: string) => Promise<GoogleIdentity> }} GoogleVerifier
 */

/**
 * @param {string[]} clientIds  OAuth client IDs whose tokens we accept (Android apps, admin web).
 * @returns {GoogleVerifier}
 */
export function createGoogleVerifier(clientIds) {
  const client = new OAuth2Client();
  return {
    async verify(idToken) {
      let payload;
      try {
        const ticket = await client.verifyIdToken({ idToken, audience: clientIds });
        payload = ticket.getPayload();
      } catch {
        throw unauthorized('GOOGLE_TOKEN_INVALID', 'Google sign-in failed. Please try again.');
      }
      if (!payload?.sub) throw unauthorized('GOOGLE_TOKEN_INVALID', 'Google sign-in failed. Please try again.');
      return {
        sub: payload.sub,
        email: payload.email?.toLowerCase(),
        emailVerified: payload.email_verified === true,
        name: payload.name,
      };
    },
  };
}

/**
 * Development-only verifier so login works without Google client IDs.
 * Accepts tokens shaped `mock:<sub>:<email>[:<name>]`. config.js refuses it in production.
 *
 * @returns {GoogleVerifier}
 */
export function createMockGoogleVerifier() {
  return {
    async verify(idToken) {
      const [prefix, sub, email, ...nameParts] = idToken.split(':');
      if (prefix !== 'mock' || !sub || !email) {
        throw unauthorized('GOOGLE_TOKEN_INVALID', 'Google sign-in failed. Please try again.');
      }
      return { sub, email: email.toLowerCase(), emailVerified: true, name: nameParts.join(':') || undefined };
    },
  };
}

/**
 * @param {{ googleVerifier: 'google' | 'mock', googleClientIds: string[] }} config
 */
export function createGoogleVerifierFromConfig(config) {
  return config.googleVerifier === 'mock' ? createMockGoogleVerifier() : createGoogleVerifier(config.googleClientIds);
}

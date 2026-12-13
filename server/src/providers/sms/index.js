import { createConsoleSmsProvider } from './console.js';

/**
 * @typedef {object} SmsProvider
 * @property {(phone: string, code: string) => Promise<void>} sendLoginOtp
 *   Send the login OTP. The real provider will use the DLT-registered sender ID and template.
 */

/**
 * @param {{ smsProvider: string }} config
 * @returns {SmsProvider}
 */
export function createSmsProvider(config) {
  switch (config.smsProvider) {
    case 'console':
      return createConsoleSmsProvider();
    default:
      throw new Error(`Unknown SMS provider: ${config.smsProvider}`);
  }
}

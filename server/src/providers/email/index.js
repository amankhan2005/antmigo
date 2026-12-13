/**
 * @typedef {{ to: string, subject: string, text: string }} EmailMessage
 * @typedef {{ send: (message: EmailMessage) => Promise<void> }} EmailProvider
 */

/**
 * Development email: prints the message instead of sending it. config.js refuses it in production.
 *
 * @param {{ from: string }} options
 * @returns {EmailProvider}
 */
export function createConsoleEmailProvider({ from }) {
  return {
    async send({ to, subject, text }) {
      console.log(`[dev email] from=${from} to=${to}\nSubject: ${subject}\n\n${text}\n[end email]`);
    },
  };
}

/**
 * @param {{ emailProvider: string, emailFrom: string }} config
 * @returns {EmailProvider}
 */
export function createEmailProvider(config) {
  switch (config.emailProvider) {
    case 'console':
      return createConsoleEmailProvider({ from: config.emailFrom });
    default:
      throw new Error(`Unknown email provider: ${config.emailProvider}`);
  }
}

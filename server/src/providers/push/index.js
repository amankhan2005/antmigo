/**
 * @typedef {{ tokens: string[], title: string, body: string, data?: Record<string, string> }} PushMessage
 * @typedef {{ send: (message: PushMessage) => Promise<void> }} PushProvider
 */

/**
 * Development push: prints the notification. FCM comes with the apps. config.js refuses it in production.
 *
 * @returns {PushProvider}
 */
export function createConsolePushProvider() {
  return {
    async send({ tokens, title, body, data }) {
      console.log(`[dev push] to ${tokens.length} device(s): ${title} — ${body}${data ? ` ${JSON.stringify(data)}` : ''}`);
    },
  };
}

/**
 * @param {{ pushProvider: string }} config
 * @returns {PushProvider}
 */
export function createPushProvider(config) {
  switch (config.pushProvider) {
    case 'console':
      return createConsolePushProvider();
    default:
      throw new Error(`Unknown push provider: ${config.pushProvider}`);
  }
}

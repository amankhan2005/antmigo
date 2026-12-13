// Development SMS provider: prints the OTP to the server console instead of sending an SMS.
// config.js refuses this provider in production.

/** @returns {import('./index.js').SmsProvider} */
export function createConsoleSmsProvider() {
  return {
    async sendLoginOtp(phone, code) {
      console.log(`[dev sms] Antmigo login code for ${phone}: ${code}`);
    },
  };
}

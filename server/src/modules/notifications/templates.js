// Messages sent to helpers about their application. Plain text for now.

export function helperVerifiedEmail({ name }) {
  return {
    subject: "You're verified: welcome to Antmigo",
    text:
      `Hi ${name},\n\n` +
      'Your Antmigo helper account is now active. Open the Antmigo Helper app to see your tasks.\n\n' +
      'Har kaam ka amigo.\nTeam Antmigo',
  };
}

export function helperRejectedEmail({ name, reason }) {
  return {
    subject: 'About your Antmigo helper application',
    text:
      `Hi ${name},\n\n` +
      'We could not approve your application this time.\n\n' +
      `Reason: ${reason}\n\n` +
      'You can fix this and apply again from the Antmigo Helper app.\n\nTeam Antmigo',
  };
}

export const helperVerifiedPush = () => ({
  title: "You're verified!",
  body: 'Your Antmigo helper account is active. You can now receive tasks.',
  data: { type: 'helper_verified' },
});

export const helperRejectedPush = () => ({
  title: 'Application update',
  body: 'We could not approve your application. Open the app to see why.',
  data: { type: 'helper_rejected' },
});

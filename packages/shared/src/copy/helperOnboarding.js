// Text shown to helpers during sign-up. The apps and the website import it from here, so the wording
// the server records consent for is the wording people saw. Bump a version when its text changes.
import { ID_TYPES } from '../constants.js';

export const DECLARATION = Object.freeze({
  version: 1,
  text: "The information I gave is true. I will follow Antmigo's code of conduct, and I am responsible for my actions during tasks.",
});

export const DOCUMENT_CONSENT = Object.freeze({
  version: 1,
  /** @param {number} retentionDays  From GET /public/config. */
  text: (retentionDays) =>
    'I agree that Antmigo stores my selfie and ID document privately to verify who I am. ' +
    "Only Antmigo's verification team can view them, and every view is recorded. " +
    `If my application is rejected, they are deleted after ${retentionDays} days.`,
});

/** Labels and upload instructions per ID type. */
export const ID_TYPE_COPY = Object.freeze({
  [ID_TYPES.MASKED_AADHAAR]: Object.freeze({
    label: 'Masked Aadhaar',
    instructions: Object.freeze([
      'Upload the masked Aadhaar from myAadhaar (only last 4 digits visible)',
      'Upload a screenshot or photo of it.',
    ]),
    last4Label: 'Last 4 digits of your Aadhaar',
  }),
  [ID_TYPES.VOTER_ID]: Object.freeze({
    label: 'Voter ID',
    instructions: Object.freeze(['Upload a photo of the front and back of your voter ID card, or a PDF.']),
    last4Label: 'Last 4 characters of your voter ID number',
  }),
  [ID_TYPES.DRIVING_LICENCE]: Object.freeze({
    label: 'Driving licence',
    instructions: Object.freeze(['Upload a photo of the front and back of your driving licence, or a PDF.']),
    last4Label: 'Last 4 characters of your licence number',
  }),
});

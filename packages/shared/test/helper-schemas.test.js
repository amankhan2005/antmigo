import { describe, expect, it } from 'vitest';
import { allowedContentTypes } from '../src/constants.js';
import { ID_TYPE_COPY } from '../src/copy/helperOnboarding.js';
import { helperApplicationSchema, verifyHelperSchema } from '../src/schemas/helper.js';

const validApplication = () => ({
  name: 'Ravi Kumar',
  email: 'Ravi@Example.com',
  address: { line: '12 MG Road, Indiranagar', city: 'Bengaluru', pincode: '560038' },
  emergencyContact: { name: 'Sita Kumar', relation: 'Sister', phone: '9811122233' },
  payoutUpi: 'Ravi.K@okaxis',
  idType: 'voter_id',
  idLast4: 'ab12',
  declarationAccepted: true,
  declarationVersion: 1,
  consentAccepted: true,
  consentVersion: 1,
});

describe('helperApplicationSchema', () => {
  it('accepts and normalises a valid application', () => {
    const parsed = helperApplicationSchema.parse(validApplication());
    expect(parsed).toMatchObject({
      email: 'ravi@example.com',
      payoutUpi: 'ravi.k@okaxis',
      idLast4: 'AB12',
      emergencyContact: { phone: '+919811122233' },
    });
  });

  it.each(['123456789012', 'ABC1234567', '12345', '12', '12-4'])('refuses ID number %s (not exactly 4 characters)', (idLast4) => {
    const result = helperApplicationSchema.safeParse({ ...validApplication(), idLast4 });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path).toEqual(['idLast4']);
  });

  it('needs digits for the masked Aadhaar', () => {
    expect(helperApplicationSchema.safeParse({ ...validApplication(), idType: 'masked_aadhaar', idLast4: '4821' }).success).toBe(true);
    expect(helperApplicationSchema.safeParse({ ...validApplication(), idType: 'masked_aadhaar', idLast4: 'AB12' }).success).toBe(false);
    const full = helperApplicationSchema.safeParse({ ...validApplication(), idType: 'masked_aadhaar', idLast4: '123412341234' });
    expect(full.error.issues).toHaveLength(1);
  });

  it('needs the current declaration and consent to be accepted', () => {
    for (const patch of [{ declarationAccepted: false }, { consentAccepted: false }, { declarationVersion: 0 }, { consentVersion: 2 }]) {
      expect(helperApplicationSchema.safeParse({ ...validApplication(), ...patch }).success).toBe(false);
    }
  });

  it('refuses unknown ID types and bad UPI IDs', () => {
    expect(helperApplicationSchema.safeParse({ ...validApplication(), idType: 'passport' }).success).toBe(false);
    expect(helperApplicationSchema.safeParse({ ...validApplication(), payoutUpi: 'not-a-upi' }).success).toBe(false);
  });
});

describe('verifyHelperSchema', () => {
  it('requires a reason to reject', () => {
    expect(verifyHelperSchema.safeParse({ decision: 'verified' }).success).toBe(true);
    expect(verifyHelperSchema.safeParse({ decision: 'rejected' }).success).toBe(false);
    expect(verifyHelperSchema.safeParse({ decision: 'rejected', reason: 'Selfie is blurred' }).success).toBe(true);
  });
});

describe('document rules', () => {
  it('takes only images for the masked Aadhaar and selfies, and PDFs too for other IDs', () => {
    expect(allowedContentTypes('id_front', 'masked_aadhaar')).not.toContain('application/pdf');
    expect(allowedContentTypes('selfie')).not.toContain('application/pdf');
    expect(allowedContentTypes('id_front', 'voter_id')).toContain('application/pdf');
    expect(allowedContentTypes('id_back', 'driving_licence')).toContain('application/pdf');
  });

  it('shows the exact masked Aadhaar instructions', () => {
    expect(ID_TYPE_COPY.masked_aadhaar.instructions).toEqual([
      'Upload the masked Aadhaar from myAadhaar (only last 4 digits visible)',
      'Upload a screenshot or photo of it.',
    ]);
  });
});

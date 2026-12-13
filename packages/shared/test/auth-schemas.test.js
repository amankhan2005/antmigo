import { describe, expect, it } from 'vitest';
import { otpVerifySchema, phoneSchema } from '../src/schemas/auth.js';

describe('phoneSchema', () => {
  it.each(['9876543210', '+919876543210', '919876543210', '09876543210', '98765 43210', '+91-98765-43210'])(
    'normalises %s',
    (input) => {
      expect(phoneSchema.parse(input)).toBe('+919876543210');
    },
  );

  it.each(['5876543210', '987654321', '98765432100', 'abc', '+19876543210'])('rejects %s', (input) => {
    expect(phoneSchema.safeParse(input).success).toBe(false);
  });
});

describe('otpVerifySchema', () => {
  it('requires a 6-digit code and an app role', () => {
    expect(otpVerifySchema.safeParse({ phone: '9876543210', code: '123456', role: 'customer' }).success).toBe(true);
    expect(otpVerifySchema.safeParse({ phone: '9876543210', code: '12345', role: 'customer' }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ phone: '9876543210', code: '123456', role: 'admin' }).success).toBe(false);
  });
});

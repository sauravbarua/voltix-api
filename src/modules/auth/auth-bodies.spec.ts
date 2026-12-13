import { resetPasswordBodySchema } from './reset-password.body';
import { signUpBodySchema } from './sign-up.body';
import { verifyEmailBodySchema } from './verify-email.body';
import { googleStartBodySchema } from './google/google-start.body';
import { updateMeBodySchema } from '../users/update-me.body';

const signUp = {
  email: '  Camille.Martin@Example.test ',
  password: 'correct-horse-battery',
  firstName: ' Camille ',
  lastName: 'Martin',
  acceptsTerms: true,
};

describe('sign-up body', () => {
  it('trims names, lower-cases the email and drops unknown fields', () => {
    const parsed = signUpBodySchema.parse({ ...signUp, role: 'ADMIN' });

    expect(parsed).toEqual({
      email: 'camille.martin@example.test',
      password: 'correct-horse-battery',
      firstName: 'Camille',
      lastName: 'Martin',
      acceptsTerms: true,
    });
  });

  it.each([
    ['terms refused', { acceptsTerms: false }],
    ['terms missing', { acceptsTerms: undefined }],
    ['password of 7 characters', { password: '1234567' }],
    ['password of 73 bytes', { password: 'x'.repeat(73) }],
    ['blank first name', { firstName: '   ' }],
    ['name of 101 characters', { lastName: 'x'.repeat(101) }],
    ['not an email', { email: 'camille' }],
  ])('rejects %s', (_label, overrides) => {
    expect(signUpBodySchema.safeParse({ ...signUp, ...overrides }).success).toBe(false);
  });

  it('accepts a password of exactly 8 characters and one of exactly 72 bytes', () => {
    expect(signUpBodySchema.safeParse({ ...signUp, password: '12345678' }).success).toBe(true);
    expect(signUpBodySchema.safeParse({ ...signUp, password: 'x'.repeat(72) }).success).toBe(true);
  });
});

describe('code bodies', () => {
  it.each(['12345', '1234567', 'abcdef', '12 345', ''])('rejects the code %j', (code) => {
    expect(verifyEmailBodySchema.safeParse({ email: 'a@example.test', code }).success).toBe(false);
  });

  it('keeps leading zeros: a code is a string', () => {
    expect(verifyEmailBodySchema.parse({ email: 'a@example.test', code: '004217' }).code).toBe(
      '004217',
    );
  });

  it('applies the sign-up password rules to the new password of a reset', () => {
    const body = { email: 'a@example.test', code: '123456' };
    expect(resetPasswordBodySchema.safeParse({ ...body, newPassword: 'short' }).success).toBe(
      false,
    );
    expect(
      resetPasswordBodySchema.safeParse({ ...body, newPassword: 'long-enough-password' }).success,
    ).toBe(true);
  });
});

describe('PATCH /me body', () => {
  it('needs at least one field, and accepts a null phone', () => {
    expect(updateMeBodySchema.safeParse({}).success).toBe(false);
    expect(updateMeBodySchema.safeParse({ phone: null }).success).toBe(true);
  });

  it('never lets the email, the role or the password through', () => {
    const parsed = updateMeBodySchema.parse({
      firstName: 'Zoé',
      email: 'x@example.test',
      role: 'ADMIN',
      passwordHash: 'x',
    });
    expect(parsed).toEqual({ firstName: 'Zoé' });
  });
});

describe('Google start body', () => {
  it('defaults acceptsTerms to false', () => {
    expect(googleStartBodySchema.parse({})).toEqual({ acceptsTerms: false });
  });
});

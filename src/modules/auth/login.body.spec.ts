import { loginBodySchema } from './login.body';

describe('loginBodySchema', () => {
  it('trims and lower-cases the email', () => {
    const parsed = loginBodySchema.parse({ email: '  Camille@Example.TEST ', password: 'x' });
    expect(parsed.email).toBe('camille@example.test');
  });

  it.each([
    ['bad email', { email: 'nope', password: 'x' }],
    ['missing password', { email: 'a@example.test' }],
    ['empty password', { email: 'a@example.test', password: '' }],
    ['password over 72 bytes', { email: 'a@example.test', password: 'a'.repeat(73) }],
  ])('rejects %s', (_name, body) => {
    expect(loginBodySchema.safeParse(body).success).toBe(false);
  });

  it('accepts a short password (a wrong one is a failed login, not a validation error)', () => {
    expect(loginBodySchema.safeParse({ email: 'a@example.test', password: 'abc' }).success).toBe(
      true,
    );
  });
});

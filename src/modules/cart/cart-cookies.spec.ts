import { testConfig } from '../../../test/helpers/test-config';
import { clearCartCookie, setCartCookie } from './cart-cookies';
import { hashCartToken, newCartToken } from './cart-token';

function fakeJar() {
  const set: [string, string, Record<string, unknown>][] = [];
  const cleared: [string, Record<string, unknown>][] = [];
  return {
    set,
    cleared,
    jar: {
      cookie: (name: string, value: string, options: Record<string, unknown>) =>
        set.push([name, value, options]),
      clearCookie: (name: string, options: Record<string, unknown>) =>
        cleared.push([name, options]),
    } as never,
  };
}

describe('cart cookie', () => {
  it('is httpOnly, SameSite=Lax, on every path and lasts CART_TTL_DAYS', () => {
    const { set, jar } = fakeJar();
    setCartCookie(jar, testConfig({ CART_TTL_DAYS: '7' }), 'token');

    expect(set).toEqual([
      [
        'cart_token',
        'token',
        { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 7 * 86_400_000 },
      ],
    ]);
  });

  it('defaults to 30 days and is Secure in production only', () => {
    const production = testConfig({
      NODE_ENV: 'production',
      ADMIN_PASSWORD: 'a-long-admin-password',
      BCRYPT_COST: '12',
      SMTP_USER: 'sender@example.test',
      SMTP_PASS: 'an-app-password',
    });
    const dev = fakeJar();
    const prod = fakeJar();
    setCartCookie(dev.jar, testConfig(), 'token');
    setCartCookie(prod.jar, production, 'token');

    expect(dev.set[0][2]).toMatchObject({ secure: false, maxAge: 30 * 86_400_000 });
    expect(prod.set[0][2]).toMatchObject({ secure: true });
  });

  it('is cleared with the path it was set with', () => {
    const { cleared, jar } = fakeJar();
    clearCartCookie(jar, testConfig());

    expect(cleared).toEqual([
      ['cart_token', { httpOnly: true, sameSite: 'lax', secure: false, path: '/' }],
    ]);
  });
});

describe('cart token', () => {
  it('is 32 random bytes in base64url, and only its SHA-256 hash is meant to be stored', () => {
    const token = newCartToken();

    expect(token).toMatch(/^[\w-]{43}$/);
    expect(newCartToken()).not.toBe(token);
    expect(hashCartToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCartToken(token)).toBe(hashCartToken(token));
    expect(hashCartToken(token)).not.toBe(token);
  });
});

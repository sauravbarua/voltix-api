import { testConfig } from '../../../test/helpers/test-config';
import { clearSessionCookies, REFRESH_COOKIE_PATH, setSessionCookies } from './auth-cookies';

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

describe('session cookies', () => {
  it('sets two httpOnly, SameSite=Lax cookies; the refresh one is limited to the auth routes', () => {
    const { set, jar } = fakeJar();
    setSessionCookies(jar, testConfig(), { accessToken: 'a', refreshToken: 'r' });

    const [access, refresh] = set;
    expect(access[0]).toBe('access_token');
    expect(access[2]).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: 15 * 60_000,
    });
    expect(refresh[0]).toBe('refresh_token');
    expect(refresh[2]).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
      maxAge: 7 * 86_400_000,
    });
  });

  it('is Secure in production only', () => {
    const production = testConfig({
      NODE_ENV: 'production',
      ADMIN_PASSWORD: 'a-long-admin-password',
      BCRYPT_COST: '12',
      SMTP_USER: 'sender@example.test',
      SMTP_PASS: 'an-app-password',
    });
    const { set, jar } = fakeJar();
    setSessionCookies(jar, production, { accessToken: 'a', refreshToken: 'r' });
    expect(set.every(([, , options]) => options.secure === true)).toBe(true);
  });

  it('clears both cookies with the same path they were set with', () => {
    const { cleared, jar } = fakeJar();
    clearSessionCookies(jar, testConfig());
    expect(cleared.map(([name, options]) => [name, options.path])).toEqual([
      ['access_token', '/'],
      ['refresh_token', REFRESH_COOKIE_PATH],
    ]);
  });
});

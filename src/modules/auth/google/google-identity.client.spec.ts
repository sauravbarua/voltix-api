import { Logger } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AppError } from '../../../common/errors/app-error';
import type { AppConfig } from '../../../config/app.config';
import { OAuth2GoogleIdentity } from './google-identity.client';

const FAKE_JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6InNlY3JldEBleGFtcGxlLmNvbSJ9.c2lnbmF0dXJl';

const config = {
  googleClientId: 'client-id',
  googleClientSecret: 'client-secret',
  googleRedirectUri: 'http://localhost:3000/auth/google/callback',
} as AppConfig;

describe('OAuth2GoogleIdentity.exchange', () => {
  afterEach(() => vi.restoreAllMocks());

  const failWith = async (message: string) => {
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { id_token: FAKE_JWT },
    } as never);
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockRejectedValue(new Error(message));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(
      new OAuth2GoogleIdentity(config).exchange('code', 'verifier'),
    ).rejects.toBeInstanceOf(AppError);
    return warn.mock.calls.map((call) => String(call[0])).join('\n');
  };

  it('does not log the token the library puts in its message', async () => {
    const logged = await failWith(`Invalid token signature: ${FAKE_JWT}`);

    expect(logged).toContain('Invalid token signature');
    expect(logged).not.toContain('eyJ');
  });

  it('does not log the payload the library puts after an expiry message', async () => {
    const logged = await failWith(
      'Token used too late, 1700000001 > 1700000000: {"email":"secret@example.com"}',
    );

    expect(logged).toContain('Token used too late');
    expect(logged).not.toContain('secret@example.com');
  });

  it('keeps a message without a colon whole, so a wrong audience can still be told apart', async () => {
    const logged = await failWith('Wrong recipient, payload audience != requiredAudience');

    expect(logged).toContain('Wrong recipient, payload audience != requiredAudience');
  });
});

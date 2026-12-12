import { JwtService } from '@nestjs/jwt';
import { testConfig } from '../../../test/helpers/test-config';
import { JWT_AUDIENCE, JWT_ISSUER, TokenService } from './token.service';

const config = testConfig();
const jwt = new JwtService();
const service = new TokenService(jwt, config);
const user = { id: '0b0f6e2a-4a5c-4c43-8d1e-2f6d1d5a9b11', role: 'CUSTOMER' as const };
const code = (value: string) => expect.objectContaining({ code: value, statusCode: 401 }) as Error;

describe('TokenService', () => {
  it('signs an HS256 token with iss, aud, sub, role and the configured lifetime', async () => {
    const token = await service.signAccess(user);
    const header = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()) as {
      alg: string;
    };
    const claims = jwt.decode<Record<string, unknown>>(token);

    expect(header.alg).toBe('HS256');
    expect(claims).toMatchObject({
      sub: user.id,
      role: 'CUSTOMER',
      iss: JWT_ISSUER,
      aud: JWT_AUDIENCE,
    });
    expect((claims.exp as number) - (claims.iat as number)).toBe(config.accessTokenTtlMinutes * 60);
    await expect(service.verifyAccess(token)).resolves.toEqual({ sub: user.id, role: 'CUSTOMER' });
  });

  it('reports an expired token as TOKEN_EXPIRED', async () => {
    const token = await jwt.signAsync(
      { role: 'CUSTOMER' },
      {
        secret: config.jwtAccessSecret,
        algorithm: 'HS256',
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        subject: user.id,
        expiresIn: -10,
      },
    );
    await expect(service.verifyAccess(token)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
      statusCode: 401,
    });
  });

  it('rejects a token signed with another secret, issuer, audience or algorithm', async () => {
    const base = { role: 'CUSTOMER' };
    const options = {
      algorithm: 'HS256' as const,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      subject: user.id,
      expiresIn: 60,
    };
    const secret = config.jwtAccessSecret;
    const bad = await Promise.all([
      jwt.signAsync(base, { ...options, secret: 'another-secret-with-more-than-32-characters' }),
      jwt.signAsync(base, { ...options, secret, issuer: 'someone-else' }),
      jwt.signAsync(base, { ...options, secret, audience: 'someone-else' }),
      jwt.signAsync(base, { ...options, secret, algorithm: 'HS512' }),
    ]);
    for (const token of bad) {
      await expect(service.verifyAccess(token)).rejects.toThrow(code('UNAUTHORIZED'));
    }
  });

  it('rejects an unsigned (alg none) token and garbage', async () => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const none = `${part({ alg: 'none', typ: 'JWT' })}.${part({ sub: user.id, role: 'ADMIN', iss: JWT_ISSUER, aud: JWT_AUDIENCE })}.`;
    await expect(service.verifyAccess(none)).rejects.toThrow(code('UNAUTHORIZED'));
    await expect(service.verifyAccess('not-a-jwt')).rejects.toThrow(code('UNAUTHORIZED'));
  });

  it('rejects a validly signed token with an unknown role', async () => {
    const token = await jwt.signAsync(
      { role: 'SUPERUSER' },
      {
        secret: config.jwtAccessSecret,
        algorithm: 'HS256',
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        subject: user.id,
        expiresIn: 60,
      },
    );
    await expect(service.verifyAccess(token)).rejects.toThrow(code('UNAUTHORIZED'));
  });
});

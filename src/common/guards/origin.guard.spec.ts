import { Reflector } from '@nestjs/core';
import { RequireOrigin } from '../decorators/require-origin.decorator';
import { AppError } from '../errors/app-error';
import { httpContext } from '../../../test/helpers/http-context';
import { testConfig } from '../../../test/helpers/test-config';
import { OriginGuard } from './origin.guard';

class Dummy {
  plain() {}
  @RequireOrigin()
  strict() {}
}

const WEB = 'http://localhost:3000';
const guard = new OriginGuard(new Reflector(), testConfig({ WEB_ORIGIN: WEB }));

interface Req {
  method?: string;
  origin?: string;
  cookies?: Record<string, string>;
}
const run = (handler: 'plain' | 'strict', { method = 'POST', origin, cookies = {} }: Req = {}) =>
  guard.canActivate(
    httpContext({ method, headers: origin ? { origin } : {}, cookies }, Dummy, handler),
  );
const forbidden = expect.objectContaining({ code: 'FORBIDDEN', statusCode: 403 }) as AppError;

describe('OriginGuard', () => {
  it('ignores reads', () => {
    expect(run('strict', { method: 'GET' })).toBe(true);
  });

  it('ignores a Bearer-only or anonymous change (no cookie)', () => {
    expect(run('plain')).toBe(true);
  });

  it.each(['access_token', 'refresh_token', 'cart_token'])(
    'checks the origin when a %s cookie is sent',
    (name) => {
      const cookies = { [name]: 'x' };
      expect(() => run('plain', { cookies })).toThrow(forbidden);
      expect(() => run('plain', { cookies, origin: 'https://evil.test' })).toThrow(forbidden);
      expect(run('plain', { cookies, origin: WEB })).toBe(true);
    },
  );

  it('always checks a @RequireOrigin() route, even with no cookie', () => {
    expect(() => run('strict')).toThrow(forbidden);
    expect(() => run('strict', { origin: 'https://evil.test' })).toThrow(forbidden);
    expect(run('strict', { origin: WEB })).toBe(true);
  });

  it.each(['PUT', 'PATCH', 'DELETE'])('covers %s', (method) => {
    expect(() => run('strict', { method })).toThrow(forbidden);
  });
});

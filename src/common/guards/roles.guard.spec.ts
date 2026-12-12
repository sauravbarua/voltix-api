import { Reflector } from '@nestjs/core';
import { AppError } from '../errors/app-error';
import { Roles } from '../decorators/roles.decorator';
import { httpContext } from '../../../test/helpers/http-context';
import { RolesGuard } from './roles.guard';

class Dummy {
  open() {}
  @Roles('ADMIN')
  adminOnly() {}
}

const guard = new RolesGuard(new Reflector());
const run = (method: 'open' | 'adminOnly', role?: 'CUSTOMER' | 'ADMIN') =>
  guard.canActivate(httpContext({ user: role ? { role } : undefined }, Dummy, method));

describe('RolesGuard', () => {
  it('lets anyone through a route without @Roles()', () => {
    expect(run('open', 'CUSTOMER')).toBe(true);
  });

  it('lets an admin through an admin route', () => {
    expect(run('adminOnly', 'ADMIN')).toBe(true);
  });

  it('refuses a customer with 403 FORBIDDEN', () => {
    expect(() => run('adminOnly', 'CUSTOMER')).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN', statusCode: 403 }) as AppError,
    );
  });

  it('refuses a request with no user', () => {
    expect(() => run('adminOnly')).toThrow(AppError);
  });
});

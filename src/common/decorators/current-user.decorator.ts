import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, AuthUser } from '../auth/auth-user';
import { AppError } from '../errors/app-error';

/** The user the JwtAuthGuard loaded. Only for routes that are not @Public(). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
    return user;
  },
);

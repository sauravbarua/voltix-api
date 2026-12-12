import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { type Observable, tap } from 'rxjs';

export const PUBLIC_CACHE_SECONDS = 30;

/** Sets Cache-Control on successful responses only, so a 404 is never cached. */
@Injectable()
export class PublicCacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();
    return next
      .handle()
      .pipe(
        tap(() => response.setHeader('Cache-Control', `public, max-age=${PUBLIC_CACHE_SECONDS}`)),
      );
  }
}

import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthUser } from '../../common/auth/auth-user';
import { REFRESH_COOKIE } from '../../common/auth/cookie-names';
import { readCookie } from '../../common/auth/read-cookie';
import { Public } from '../../common/decorators/public.decorator';
import { RequireOrigin } from '../../common/decorators/require-origin.decorator';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';
import { clearSessionCookies, setSessionCookies } from './auth-cookies';
import { AuthService } from './auth.service';
import { LoginBody } from './login.body';

// Public because the caller has no valid access token yet (or no more). They are protected
// by the Origin check (every route here) and by stricter throttles.
@Public()
@RequireOrigin()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfig,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: AuthUser }> {
    const session = await this.auth.login(body.email, body.password);
    setSessionCookies(response, this.config, session);
    return { user: session.user };
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: AuthUser }> {
    const presented = readCookie(request, REFRESH_COOKIE);
    if (!presented) throw new AppError('UNAUTHORIZED', 401, 'Refresh token missing');
    const session = await this.auth.refresh(presented);
    setSessionCookies(response, this.config, session);
    return { user: session.user };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(readCookie(request, REFRESH_COOKIE));
    clearSessionCookies(response, this.config);
  }
}

import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthUser } from '../../../common/auth/auth-user';
import { OAUTH_STATE_COOKIE } from '../../../common/auth/cookie-names';
import { readCookie } from '../../../common/auth/read-cookie';
import { Public } from '../../../common/decorators/public.decorator';
import { RequireOrigin } from '../../../common/decorators/require-origin.decorator';
import { AppConfig } from '../../../config/app.config';
import { CartService } from '../../cart/cart.service';
import { mergeGuestCartAtLogin } from '../../cart/merge-at-login';
import { clearOAuthStateCookie, setOAuthStateCookie, setSessionCookies } from '../auth-cookies';
import { GoogleAuthService } from './google-auth.service';
import { GoogleCallbackBody } from './google-callback.body';
import { GoogleStartBody } from './google-start.body';

@Public()
@RequireOrigin()
@Controller('auth/google')
export class GoogleController {
  constructor(
    private readonly google: GoogleAuthService,
    private readonly config: AppConfig,
    private readonly cart: CartService,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('start')
  @HttpCode(200)
  async start(
    @Body() body: GoogleStartBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ url: string }> {
    const { state, url } = await this.google.start(body.acceptsTerms);
    setOAuthStateCookie(response, this.config, state);
    return { url };
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('callback')
  @HttpCode(200)
  async callback(
    @Body() body: GoogleCallbackBody,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: AuthUser }> {
    const session = await this.google.callback({
      code: body.code,
      state: body.state,
      stateCookie: readCookie(request, OAUTH_STATE_COOKIE),
    });
    clearOAuthStateCookie(response, this.config);
    setSessionCookies(response, this.config, session);
    await mergeGuestCartAtLogin(this.cart, this.config, request, response, session.user.id);
    return { user: session.user };
  }
}

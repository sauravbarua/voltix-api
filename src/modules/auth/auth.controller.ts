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
import { CartService } from '../cart/cart.service';
import { mergeGuestCartAtLogin } from '../cart/merge-at-login';
import { clearSessionCookies, setSessionCookies } from './auth-cookies';
import { AccountService } from './account.service';
import { AuthService } from './auth.service';
import { EmailBody } from './email.body';
import { LoginBody } from './login.body';
import { ResetPasswordBody } from './reset-password.body';
import { SignUpBody } from './sign-up.body';
import { VerifyEmailBody } from './verify-email.body';

// The same answer whether or not the address has an account.
const CODE_REQUESTED = { message: 'If this address can receive a code, it is on its way' } as const;

// Public because the caller has no valid access token yet (or no more). They are protected
// by the Origin check (every route here) and by stricter throttles.
@Public()
@RequireOrigin()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly account: AccountService,
    private readonly config: AppConfig,
    private readonly cart: CartService,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginBody,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ user: AuthUser }> {
    const session = await this.auth.login(body.email, body.password);
    setSessionCookies(response, this.config, session);
    await mergeGuestCartAtLogin(this.cart, this.config, request, response, session.user.id);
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

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('sign-up')
  @HttpCode(202)
  async signUp(@Body() body: SignUpBody): Promise<typeof CODE_REQUESTED> {
    await this.account.signUp(body);
    return CODE_REQUESTED;
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-email')
  @HttpCode(204)
  async verifyEmail(@Body() body: VerifyEmailBody): Promise<void> {
    await this.account.verifyEmail(body.email, body.code);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('resend-verification')
  @HttpCode(202)
  async resendVerification(@Body() body: EmailBody): Promise<typeof CODE_REQUESTED> {
    await this.account.resendVerification(body.email);
    return CODE_REQUESTED;
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(202)
  async forgotPassword(@Body() body: EmailBody): Promise<typeof CODE_REQUESTED> {
    await this.account.requestPasswordReset(body.email);
    return CODE_REQUESTED;
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(@Body() body: ResetPasswordBody): Promise<void> {
    await this.account.resetPassword(body.email, body.code, body.newPassword);
  }
}

import type { Request, Response } from 'express';
import { CART_COOKIE } from '../../common/auth/cookie-names';
import { readCookie } from '../../common/auth/read-cookie';
import type { AppConfig } from '../../config/app.config';
import { clearCartCookie } from './cart-cookies';
import type { CartService } from './cart.service';

/**
 * Called by every way of logging in, once the session exists. The guest cart (if the browser has
 * one) joins the user's cart, and the cookie is cleared so the browser stops sending it.
 */
export async function mergeGuestCartAtLogin(
  cart: CartService,
  config: AppConfig,
  request: Request,
  response: Pick<Response, 'clearCookie'>,
  userId: string,
): Promise<void> {
  const token = readCookie(request, CART_COOKIE);
  if (!token) return;
  await cart.mergeGuestCart(userId, token);
  clearCartCookie(response, config);
}

import { Body, Controller, Delete, Get, Param, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { AppConfig } from '../../config/app.config';
import { AddCartItemBody } from './add-cart-item.body';
import { setCartCookie } from './cart-cookies';
import { CartItemParams } from './cart-item.params';
import { type CartOwner, CurrentCartOwner } from './cart-owner';
import { type CartChange, CartService } from './cart.service';
import type { Cart } from './cart.types';
import { UpdateCartItemBody } from './update-cart-item.body';

// Guests and logged-in users share these routes. A guest is told apart by the cart_token cookie,
// so the Origin guard already protects every change that relies on it. These answers are never cached.
@OptionalAuth()
@Controller('cart')
export class CartController {
  constructor(
    private readonly cart: CartService,
    private readonly config: AppConfig,
  ) {}

  @Get()
  get(@CurrentCartOwner() owner: CartOwner): Promise<Cart> {
    return this.cart.get(owner);
  }

  @Post('items')
  async add(
    @CurrentCartOwner() owner: CartOwner,
    @Body() body: AddCartItemBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Cart> {
    return this.answer(response, await this.cart.add(owner, body));
  }

  @Patch('items/:id')
  async update(
    @CurrentCartOwner() owner: CartOwner,
    @Param() params: CartItemParams,
    @Body() body: UpdateCartItemBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Cart> {
    return this.answer(response, await this.cart.setQuantity(owner, params.id, body.quantity));
  }

  @Delete('items/:id')
  async remove(
    @CurrentCartOwner() owner: CartOwner,
    @Param() params: CartItemParams,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Cart> {
    return this.answer(response, await this.cart.remove(owner, params.id));
  }

  /** The cookie is set again on every change, so its lifetime slides with the cart's expiry. */
  private answer(response: Response, change: CartChange): Cart {
    if (change.guestToken) setCartCookie(response, this.config, change.guestToken);
    return change.cart;
  }
}

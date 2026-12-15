import { Body, Controller, Headers, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Order } from '../orders/order.types';
import { CheckoutBody } from './checkout.body';
import { CheckoutService } from './checkout.service';
import { readIdempotencyKey } from './idempotency-key';

// The throttler runs before authentication, so the limit counts requests per client address.
@Roles('CUSTOMER')
@Controller('checkout')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body() body: CheckoutBody,
    @Headers('idempotency-key') idempotencyKey: string | string[] | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const result = await this.checkout.checkout(user, {
      shippingAddressId: body.shippingAddressId,
      idempotencyKey: readIdempotencyKey(idempotencyKey),
    });
    const answer: { order: Order; checkoutUrl: string | null } = {
      order: result.order,
      checkoutUrl: result.checkoutUrl,
    };
    // 201 for the order this request created, 200 when the key had already created it. The status is
    // set here, not with @HttpCode: Nest applies the decorator's status after the handler returns.
    response.status(result.created ? 201 : 200).json(answer);
  }
}

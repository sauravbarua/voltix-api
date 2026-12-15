import {
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  type RawBodyRequest,
  Req,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { AppError } from '../../common/errors/app-error';
import { StripeWebhookVerifier } from '../../infrastructure/payments/stripe-webhook-verifier';
import { StripeWebhookService } from './stripe-webhook.service';

// No login and no throttle: Stripe calls this, and its signature is the only proof of who is calling.
@Public()
@SkipThrottle()
@Controller('webhooks/stripe')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);

  constructor(
    private readonly verifier: StripeWebhookVerifier,
    private readonly webhooks: StripeWebhookService,
  ) {}

  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
  ): Promise<{ received: true }> {
    if (!request.rawBody) {
      // Not the sender's fault: the app was created without `rawBody: true`.
      this.logger.error(
        'The raw request body is not available: create the app with { rawBody: true }',
      );
      throw new AppError('INTERNAL_ERROR', 500, 'The webhook cannot be verified');
    }
    if (!signature) throw new AppError('BAD_REQUEST', 400, 'Missing webhook signature');

    await this.webhooks.process(this.verifier.verify(request.rawBody, signature));
    return { received: true };
  }
}

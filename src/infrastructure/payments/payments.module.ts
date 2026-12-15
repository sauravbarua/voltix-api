import { Module } from '@nestjs/common';
import { StripeService } from './stripe.service';
import { StripeWebhookVerifier } from './stripe-webhook-verifier';

@Module({
  providers: [StripeService, StripeWebhookVerifier],
  exports: [StripeService, StripeWebhookVerifier],
})
export class PaymentsModule {}

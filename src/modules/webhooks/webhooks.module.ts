import { Module } from '@nestjs/common';
import { PaymentsModule } from '../../infrastructure/payments/payments.module';
import { OrdersModule } from '../orders/orders.module';
import { StripeWebhookController } from './stripe-webhook.controller';
import { StripeWebhookService } from './stripe-webhook.service';

@Module({
  imports: [OrdersModule, PaymentsModule],
  controllers: [StripeWebhookController],
  providers: [StripeWebhookService],
})
export class WebhooksModule {}

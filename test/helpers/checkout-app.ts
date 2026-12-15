import { StripeService } from '../../src/infrastructure/payments/stripe.service';
import { FakeStripe } from './fake-stripe';
import { withoutThrottling } from './no-throttle';
import { startTestApp, type TestApp } from './test-app';

export interface CheckoutTestApp extends TestApp {
  stripe: FakeStripe;
}

/** The whole app with a fake Stripe, and with the throttler off unless `throttled` is set. */
export async function startCheckoutApp(
  options: { throttled?: boolean } = {},
): Promise<CheckoutTestApp> {
  const stripe = new FakeStripe();
  const testApp = await startTestApp((builder) => {
    const withStripe = builder.overrideProvider(StripeService).useValue(stripe);
    return options.throttled ? withStripe : withoutThrottling(withStripe);
  });
  return Object.assign(testApp, { stripe });
}

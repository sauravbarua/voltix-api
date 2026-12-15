import { ThrottlerStorage } from '@nestjs/throttler';
import type { TestingModuleBuilder } from '@nestjs/testing';

/**
 * Replaces the throttler's counters with ones that never block. Every request in a test comes
 * from one address, so a test that makes many requests (or a route limited to 5 a minute) would
 * otherwise be refused. The throttle itself is tested in its own file, with the real counters.
 */
export function withoutThrottling(builder: TestingModuleBuilder): TestingModuleBuilder {
  return builder.overrideProvider(ThrottlerStorage).useValue({
    increment: () =>
      Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
  });
}

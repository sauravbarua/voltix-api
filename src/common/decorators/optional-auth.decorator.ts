import { SetMetadata } from '@nestjs/common';

export const OPTIONAL_AUTH_KEY = 'optionalAuth';

/**
 * The route works with or without a login (the cart). A request without a token goes through
 * as a guest; a request with a token must have a valid one, so an expired login is answered
 * with 401 and the web app can refresh it instead of silently showing a guest's cart.
 */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH_KEY, true);

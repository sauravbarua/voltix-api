import { SetMetadata } from '@nestjs/common';

export const REQUIRE_ORIGIN_KEY = 'requireOrigin';

/** The Origin header is checked on this route even without a cookie (login, refresh, logout). */
export const RequireOrigin = () => SetMetadata(REQUIRE_ORIGIN_KEY, true);

import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** The route needs no login: the global JwtAuthGuard lets it through. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

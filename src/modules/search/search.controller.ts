import { Public } from '../../common/decorators/public.decorator';
import { Controller, Get, Query, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PublicCacheInterceptor } from '../../common/interceptors/public-cache.interceptor';
import type { SuggestionsResponse } from '../catalog/catalog.types';
import { SuggestionsQuery } from './search.query';
import { SearchService } from './search.service';

@Public()
@Controller('search')
@UseInterceptors(PublicCacheInterceptor)
export class SearchController {
  constructor(private readonly search: SearchService) {}

  // Typing triggers many calls, so this route has its own, tighter limit.
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('suggestions')
  suggestions(@Query() query: SuggestionsQuery): Promise<SuggestionsResponse> {
    return this.search.suggestions(query.q);
  }
}

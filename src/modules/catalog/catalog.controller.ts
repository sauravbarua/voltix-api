import { Public } from '../../common/decorators/public.decorator';
import { Controller, Get, UseInterceptors } from '@nestjs/common';
import { PublicCacheInterceptor } from '../../common/interceptors/public-cache.interceptor';
import type { HomeResponse, SitemapResponse } from './catalog.types';
import { CatalogService } from './catalog.service';

@Public()
@Controller()
@UseInterceptors(PublicCacheInterceptor)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('home')
  home(): Promise<HomeResponse> {
    return this.catalog.home();
  }

  @Get('sitemap')
  sitemap(): Promise<SitemapResponse> {
    return this.catalog.sitemap();
  }
}

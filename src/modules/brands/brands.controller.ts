import { Public } from '../../common/decorators/public.decorator';
import { Controller, Get, Param, UseInterceptors } from '@nestjs/common';
import { PublicCacheInterceptor } from '../../common/interceptors/public-cache.interceptor';
import type { BrandSummary } from '../catalog/catalog.types';
import { BrandsService } from './brands.service';

@Public()
@Controller('brands')
@UseInterceptors(PublicCacheInterceptor)
export class BrandsController {
  constructor(private readonly brands: BrandsService) {}

  @Get()
  async list(): Promise<{ items: BrandSummary[] }> {
    return { items: await this.brands.list() };
  }

  @Get(':slug')
  detail(@Param('slug') slug: string): Promise<BrandSummary> {
    return this.brands.detail(slug);
  }
}

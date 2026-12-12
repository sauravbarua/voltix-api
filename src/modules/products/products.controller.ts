import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { PublicCacheInterceptor } from '../../common/interceptors/public-cache.interceptor';
import type { ProductCard, ProductDetail, ProductListing } from '../catalog/catalog.types';
import { ListProductsQuery } from './list-products.query';
import { ProductsService } from './products.service';

@Controller('products')
@UseInterceptors(PublicCacheInterceptor)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(@Query() query: ListProductsQuery): Promise<ProductListing> {
    return this.products.list(query);
  }

  // Phase 4 adds `GET compare`; it must be declared above ':slug'.
  @Get(':slug')
  detail(@Param('slug') slug: string): Promise<ProductDetail> {
    return this.products.detail(slug);
  }

  @Get(':slug/related')
  related(@Param('slug') slug: string): Promise<{ items: ProductCard[] }> {
    return this.products.related(slug);
  }
}

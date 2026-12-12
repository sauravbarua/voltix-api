import { Public } from '../../common/decorators/public.decorator';
import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { PublicCacheInterceptor } from '../../common/interceptors/public-cache.interceptor';
import type {
  CompareResponse,
  ProductCard,
  ProductDetail,
  ProductListing,
} from '../catalog/catalog.types';
import { CompareQuery } from './compare/compare.query';
import { CompareService } from './compare/compare.service';
import { ListingService } from './listing/listing.service';
import { ListProductsQuery } from './list-products.query';
import { ProductsService } from './products.service';

@Public()
@Controller('products')
@UseInterceptors(PublicCacheInterceptor)
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly listing: ListingService,
    private readonly compareService: CompareService,
  ) {}

  @Get()
  list(@Query() query: ListProductsQuery): Promise<ProductListing> {
    return this.listing.list(query);
  }

  // Declared above ':slug', otherwise "compare" would be read as a slug.
  @Get('compare')
  compare(@Query() query: CompareQuery): Promise<CompareResponse> {
    return this.compareService.compare(query.slugs);
  }

  @Get(':slug')
  detail(@Param('slug') slug: string): Promise<ProductDetail> {
    return this.products.detail(slug);
  }

  @Get(':slug/related')
  related(@Param('slug') slug: string): Promise<{ items: ProductCard[] }> {
    return this.products.related(slug);
  }
}

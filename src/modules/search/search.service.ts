import { Injectable } from '@nestjs/common';
import { BrandsService } from '../brands/brands.service';
import type { SuggestionsResponse } from '../catalog/catalog.types';
import { CategoriesService } from '../categories/categories.service';
import { ListingService } from '../products/listing/listing.service';
import { ProductCardService } from '../products/product-card.service';
import { rankByName } from './rank-names';

const MAX_PRODUCTS = 5;
const MAX_CATEGORIES = 3;
const MAX_BRANDS = 3;

@Injectable()
export class SearchService {
  constructor(
    private readonly categories: CategoriesService,
    private readonly brands: BrandsService,
    private readonly listing: ListingService,
    private readonly cards: ProductCardService,
  ) {}

  async suggestions(q: string): Promise<SuggestionsResponse> {
    const index = await this.categories.loadIndex();
    const [ids, brands] = await Promise.all([
      this.listing.matchingIds(index.allVisibleIds(), q, MAX_PRODUCTS),
      this.brands.list(),
    ]);
    const cards = await this.cards.byIds(ids);

    return {
      products: cards.map((card) => ({
        id: card.id,
        slug: card.slug,
        name: card.name,
        brand: card.brand,
        image: card.image,
        priceFromCents: card.priceFromCents,
      })),
      categories: rankByName(index.visibleRows(), q, MAX_CATEGORIES).map(({ id, name, slug }) => ({
        id,
        name,
        slug,
      })),
      brands: rankByName(brands, q, MAX_BRANDS).map(({ id, name, slug }) => ({ id, name, slug })),
    };
  }
}

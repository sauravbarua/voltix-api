import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { CompareService } from './compare/compare.service';
import { ListingService } from './listing/listing.service';
import { ProductCardService } from './product-card.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [CategoriesModule],
  controllers: [ProductsController],
  providers: [ProductCardService, ProductsService, ListingService, CompareService],
  exports: [ProductCardService, ListingService],
})
export class ProductsModule {}

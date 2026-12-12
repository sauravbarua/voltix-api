import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module';
import { CategoriesModule } from '../categories/categories.module';
import { ProductsModule } from '../products/products.module';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';

@Module({
  imports: [CategoriesModule, BrandsModule, ProductsModule],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}

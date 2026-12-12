import { Module } from '@nestjs/common';
import { BrandsModule } from '../brands/brands.module';
import { CategoriesModule } from '../categories/categories.module';
import { ProductsModule } from '../products/products.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';

@Module({
  imports: [CategoriesModule, BrandsModule, ProductsModule],
  controllers: [CatalogController],
  providers: [CatalogService],
})
export class CatalogModule {}

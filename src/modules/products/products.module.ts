import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { ProductCardService } from './product-card.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [CategoriesModule],
  controllers: [ProductsController],
  providers: [ProductCardService, ProductsService],
  exports: [ProductCardService],
})
export class ProductsModule {}

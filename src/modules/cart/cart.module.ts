import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';

@Module({
  imports: [CategoriesModule],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}

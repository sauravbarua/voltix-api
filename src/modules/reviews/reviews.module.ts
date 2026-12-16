import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { PublicReviewsController } from './public-reviews.controller';
import { ReviewsAdminController } from './reviews-admin.controller';
import { ReviewsAdminService } from './reviews-admin.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [CategoriesModule],
  controllers: [PublicReviewsController, ReviewsController, ReviewsAdminController],
  providers: [ReviewsService, ReviewsAdminService],
})
export class ReviewsModule {}

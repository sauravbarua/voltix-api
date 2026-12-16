import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { ListReviewsQuery } from './review.bodies';
import type { Review, ReviewPage } from './review.types';
import { ReviewsService } from './reviews.service';

@Public()
@Controller('products/:slug/reviews')
export class PublicReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  list(@Param('slug') slug: string, @Query() query: ListReviewsQuery): Promise<ReviewPage<Review>> {
    return this.reviews.list(slug, query);
  }
}

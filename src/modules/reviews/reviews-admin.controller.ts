import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminReviewsQuery, ReviewParams } from './review.bodies';
import type { AdminReview, ReviewPage } from './review.types';
import { ReviewsAdminService } from './reviews-admin.service';

@Roles('ADMIN')
@Controller('admin/reviews')
export class ReviewsAdminController {
  constructor(private readonly reviews: ReviewsAdminService) {}

  @Get()
  list(@Query() query: AdminReviewsQuery): Promise<ReviewPage<AdminReview>> {
    return this.reviews.list(query);
  }

  @Post(':id/hide')
  @HttpCode(200)
  hide(@Param() params: ReviewParams): Promise<AdminReview> {
    return this.reviews.setStatus(params.id, 'HIDDEN');
  }

  @Post(':id/unhide')
  @HttpCode(200)
  unhide(@Param() params: ReviewParams): Promise<AdminReview> {
    return this.reviews.setStatus(params.id, 'PUBLISHED');
  }
}

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CreateReviewBody, MyReviewsQuery, ReviewParams, UpdateReviewBody } from './review.bodies';
import type { Eligibility, MyReview, Review, ReviewPage } from './review.types';
import { ReviewsService } from './reviews.service';

// Customers write reviews; the author always comes from the token. Admins moderate through /admin/reviews.
@Roles('CUSTOMER')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('products/:slug/reviews/eligibility')
  eligibility(@CurrentUser() user: AuthUser, @Param('slug') slug: string): Promise<Eligibility> {
    return this.reviews.eligibility(user.id, slug);
  }

  @Post('products/:slug/reviews')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  create(
    @CurrentUser() user: AuthUser,
    @Param('slug') slug: string,
    @Body() body: CreateReviewBody,
  ): Promise<Review> {
    return this.reviews.create(user.id, slug, body);
  }

  @Patch('reviews/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param() params: ReviewParams,
    @Body() body: UpdateReviewBody,
  ): Promise<Review> {
    return this.reviews.update(user.id, params.id, body);
  }

  @Delete('reviews/:id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param() params: ReviewParams): Promise<void> {
    return this.reviews.remove(user.id, params.id);
  }

  @Get('me/reviews')
  mine(
    @CurrentUser() user: AuthUser,
    @Query() query: MyReviewsQuery,
  ): Promise<ReviewPage<MyReview>> {
    return this.reviews.mine(user.id, query);
  }
}

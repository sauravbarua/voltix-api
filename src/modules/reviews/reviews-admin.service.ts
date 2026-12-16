import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { count, desc, eq, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { products, reviews, users } from '../../database/schema';
import { lockProduct, recomputeRating } from './rating-aggregate';
import type { AdminReviewsQuery } from './review.bodies';
import { reviewColumns, toReview } from './review-rows';
import type { AdminReview, ReviewPage, ReviewStatus } from './review.types';

const reviewNotFound = () => AppError.notFound('Review not found');

const adminColumns = {
  ...reviewColumns,
  productId: products.id,
  productName: products.name,
  productSlug: products.slug,
};

@Injectable()
export class ReviewsAdminService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async list(query: AdminReviewsQuery): Promise<ReviewPage<AdminReview>> {
    const where = query.status ? eq(reviews.status, query.status) : undefined;
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(reviews).where(where),
      this.select()
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(toAdminReview), page: query.page, pageSize: query.pageSize, total };
  }

  /**
   * Hides or shows a review. It is idempotent: asking for the state a review is already in changes
   * nothing. The aggregates are recomputed behind the product lock like any other review change.
   */
  async setStatus(id: string, status: ReviewStatus): Promise<AdminReview> {
    const [review] = await this.db
      .select({ productId: reviews.productId })
      .from(reviews)
      .where(eq(reviews.id, id));
    if (!review) throw reviewNotFound();
    await this.db.transaction(async (tx) => {
      await lockProduct(tx, review.productId);
      const [changed] = await tx
        .update(reviews)
        // Moderation is not an edit by the author: `updated_at` keeps the time of their last edit.
        .set({ status, updatedAt: sql`${reviews.updatedAt}` })
        .where(eq(reviews.id, id))
        .returning({ id: reviews.id });
      if (!changed) throw reviewNotFound();
      await recomputeRating(tx, review.productId);
    });
    const [row] = await this.select().where(eq(reviews.id, id));
    return toAdminReview(row);
  }

  private select() {
    return this.db
      .select(adminColumns)
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .innerJoin(products, eq(products.id, reviews.productId));
  }
}

function toAdminReview(row: {
  id: string;
  rating: number;
  title: string;
  body: string;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt: Date;
  firstName: string;
  lastName: string;
  productId: string;
  productName: string;
  productSlug: string;
}): AdminReview {
  return {
    ...toReview(row),
    status: row.status,
    product: { id: row.productId, name: row.productName, slug: row.productSlug },
  };
}

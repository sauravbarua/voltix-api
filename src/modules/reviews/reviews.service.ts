import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { orderItems, orders, products, reviews, users } from '../../database/schema';
import { CategoriesService } from '../categories/categories.service';
import { lockProduct, recomputeRating } from './rating-aggregate';
import type {
  CreateReviewBody,
  ListReviewsQuery,
  MyReviewsQuery,
  ReviewSort,
  UpdateReviewBody,
} from './review.bodies';
import { reviewColumns, toReview } from './review-rows';
import type { Eligibility, MyReview, Review, ReviewPage } from './review.types';

/** Order statuses that count as a purchase: the customer has paid. */
const PURCHASE_STATUSES = ['PAID', 'SHIPPED', 'DELIVERED'] as const;

const SORT_ORDER: Record<ReviewSort, SQL[]> = {
  newest: [desc(reviews.createdAt), desc(reviews.id)],
  oldest: [asc(reviews.createdAt), asc(reviews.id)],
  rating_desc: [desc(reviews.rating), desc(reviews.createdAt), desc(reviews.id)],
  rating_asc: [asc(reviews.rating), desc(reviews.createdAt), desc(reviews.id)],
};

const reviewNotFound = () => AppError.notFound('Review not found');

type Reader = Pick<Database, 'select'>;

/** Did this customer pay for an order that contains this product? */
async function hasPurchased(reader: Reader, userId: string, productId: string): Promise<boolean> {
  const [found] = await reader
    .select({ id: orderItems.id })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orders.userId, userId),
        inArray(orders.status, PURCHASE_STATUSES),
        eq(orderItems.productId, productId),
      ),
    )
    .limit(1);
  return found !== undefined;
}

@Injectable()
export class ReviewsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
  ) {}

  /** Published reviews of a product that is on sale, with the sort and the star filter of the page. */
  async list(slug: string, query: ListReviewsQuery): Promise<ReviewPage<Review>> {
    const productId = await this.findProductId(slug);
    const where = and(
      eq(reviews.productId, productId),
      eq(reviews.status, 'PUBLISHED'),
      query.rating === undefined ? undefined : eq(reviews.rating, query.rating),
    );
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(reviews).where(where),
      this.db
        .select(reviewColumns)
        .from(reviews)
        .innerJoin(users, eq(users.id, reviews.userId))
        .where(where)
        .orderBy(...SORT_ORDER[query.sort])
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(toReview), page: query.page, pageSize: query.pageSize, total };
  }

  async eligibility(userId: string, slug: string): Promise<Eligibility> {
    const productId = await this.findProductId(slug);
    const [own] = await this.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.productId, productId), eq(reviews.userId, userId)));
    if (own) return { canReview: false, reason: 'ALREADY_REVIEWED', reviewId: own.id };
    if (!(await hasPurchased(this.db, userId, productId))) {
      return { canReview: false, reason: 'NOT_PURCHASED', reviewId: null };
    }
    return { canReview: true, reason: null, reviewId: null };
  }

  /**
   * The checks and the insert run behind the product lock, so two requests of one customer cannot
   * both pass "no review yet", and the aggregates are recomputed from committed rows.
   */
  async create(userId: string, slug: string, input: CreateReviewBody): Promise<Review> {
    const productId = await this.findProductId(slug);
    const id = await this.db.transaction(async (tx) => {
      await lockProduct(tx, productId);
      const [own] = await tx
        .select({ id: reviews.id })
        .from(reviews)
        .where(and(eq(reviews.productId, productId), eq(reviews.userId, userId)));
      if (own)
        throw new AppError('REVIEW_ALREADY_EXISTS', 409, 'You have already reviewed this product');
      if (!(await hasPurchased(tx, userId, productId))) {
        throw new AppError(
          'REVIEW_NOT_ALLOWED',
          403,
          'Only customers who bought this product can review it',
        );
      }
      const [created] = await tx
        .insert(reviews)
        .values({ productId, userId, rating: input.rating, title: input.title, body: input.body })
        .returning({ id: reviews.id });
      await recomputeRating(tx, productId);
      return created.id;
    });
    return this.get(id);
  }

  /** An author edits their own review. Someone else's review is a 404, so ids reveal nothing. */
  async update(userId: string, id: string, input: UpdateReviewBody): Promise<Review> {
    const productId = await this.ownProductId(userId, id);
    await this.db.transaction(async (tx) => {
      await lockProduct(tx, productId);
      const [changed] = await tx
        .update(reviews)
        .set({
          ...(input.rating !== undefined ? { rating: input.rating } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.body !== undefined ? { body: input.body } : {}),
        })
        .where(and(eq(reviews.id, id), eq(reviews.userId, userId)))
        .returning({ id: reviews.id });
      if (!changed) throw reviewNotFound();
      await recomputeRating(tx, productId);
    });
    return this.get(id);
  }

  async remove(userId: string, id: string): Promise<void> {
    const productId = await this.ownProductId(userId, id);
    await this.db.transaction(async (tx) => {
      await lockProduct(tx, productId);
      const removed = await tx
        .delete(reviews)
        .where(and(eq(reviews.id, id), eq(reviews.userId, userId)))
        .returning({ id: reviews.id });
      if (removed.length === 0) throw reviewNotFound();
      await recomputeRating(tx, productId);
    });
  }

  /** The customer's own reviews, hidden ones included, newest first. */
  async mine(userId: string, query: MyReviewsQuery): Promise<ReviewPage<MyReview>> {
    const where = eq(reviews.userId, userId);
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(reviews).where(where),
      this.db
        .select({ ...reviewColumns, productName: products.name, productSlug: products.slug })
        .from(reviews)
        .innerJoin(users, eq(users.id, reviews.userId))
        .innerJoin(products, eq(products.id, reviews.productId))
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        ...toReview(row),
        status: row.status,
        product: { name: row.productName, slug: row.productSlug },
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  private async get(id: string): Promise<Review> {
    const [row] = await this.db
      .select(reviewColumns)
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .where(eq(reviews.id, id));
    if (!row) throw reviewNotFound();
    return toReview(row);
  }

  private async ownProductId(userId: string, id: string): Promise<string> {
    const [review] = await this.db
      .select({ productId: reviews.productId })
      .from(reviews)
      .where(and(eq(reviews.id, id), eq(reviews.userId, userId)));
    if (!review) throw reviewNotFound();
    return review.productId;
  }

  /** Same rule as the product page: reviews exist for a product that is on sale in a visible category. */
  private async findProductId(slug: string): Promise<string> {
    const [index, [product]] = await Promise.all([
      this.categories.loadIndex(),
      this.db
        .select({ id: products.id, categoryId: products.categoryId })
        .from(products)
        .where(and(eq(products.slug, slug), eq(products.status, 'ACTIVE')))
        .limit(1),
    ]);
    if (!product || !index.isVisible(product.categoryId))
      throw AppError.notFound('Product not found');
    return product.id;
  }
}

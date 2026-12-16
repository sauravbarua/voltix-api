import { reviews, users } from '../../database/schema';
import { authorName } from './author-name';
import type { Review } from './review.types';

/** What a review answer needs from `reviews` joined with its author. */
export const reviewColumns = {
  id: reviews.id,
  rating: reviews.rating,
  title: reviews.title,
  body: reviews.body,
  status: reviews.status,
  createdAt: reviews.createdAt,
  updatedAt: reviews.updatedAt,
  firstName: users.firstName,
  lastName: users.lastName,
};

export interface ReviewRow {
  id: string;
  rating: number;
  title: string;
  body: string;
  status: 'PUBLISHED' | 'HIDDEN';
  createdAt: Date;
  updatedAt: Date;
  firstName: string;
  lastName: string;
}

export function toReview(row: ReviewRow): Review {
  return {
    id: row.id,
    rating: row.rating,
    title: row.title,
    body: row.body,
    authorName: authorName(row.firstName, row.lastName),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

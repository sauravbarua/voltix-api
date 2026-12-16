export type ReviewStatus = 'PUBLISHED' | 'HIDDEN';

/** The `Review` of the API contract. */
export interface Review {
  id: string;
  rating: number;
  title: string;
  body: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

/** A customer's own review: the product it is about, and whether an admin hid it. */
export interface MyReview extends Review {
  status: ReviewStatus;
  product: { name: string; slug: string };
}

export interface AdminReview extends Review {
  status: ReviewStatus;
  product: { id: string; name: string; slug: string };
}

export interface ReviewPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Eligibility {
  canReview: boolean;
  /** Why not: the product was never bought, or the customer already reviewed it. Null when they can. */
  reason: 'NOT_PURCHASED' | 'ALREADY_REVIEWED' | null;
  /** The customer's own review of this product, if any, so the page can offer to edit it. */
  reviewId: string | null;
}

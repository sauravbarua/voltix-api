import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../../database/database.type';
import { carts } from '../../database/schema';

@Injectable()
export class GuestCartCleanup {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Deletes the guest carts past their expiry (their lines go with them). Returns how many. */
  async deleteExpired(): Promise<number> {
    const deleted = await this.db
      .delete(carts)
      .where(and(isNull(carts.userId), lt(carts.expiresAt, sql`now()`)))
      .returning({ id: carts.id });
    return deleted.length;
  }
}

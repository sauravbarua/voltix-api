import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { addresses, users } from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';
import type { Address } from './address.types';
import type { CreateAddressBody } from './create-address.body';
import { toAddress } from './to-address';
import type { UpdateAddressBody } from './update-address.body';

/** A book this size is plenty for a household, and it stops one account from filling the table. */
export const MAX_ADDRESSES_PER_USER = 10;

const addressNotFound = () => AppError.notFound('Address not found');

/**
 * Every change takes the user's row lock first, so two requests of one user (a second tab, a
 * double click) change the book one after the other. That is what keeps the count under the
 * limit and the default unique without retries; the partial unique index stays as the backstop.
 */
@Injectable()
export class AddressesService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** The default first, then the newest. */
  async list(userId: string): Promise<Address[]> {
    const rows = await this.db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, userId))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt), desc(addresses.id));
    return rows.map(toAddress);
  }

  async create(userId: string, input: CreateAddressBody): Promise<Address> {
    return this.db.transaction(async (tx) => {
      await this.lockBook(tx, userId);
      const [{ total }] = await tx
        .select({ total: count() })
        .from(addresses)
        .where(eq(addresses.userId, userId));
      if (total >= MAX_ADDRESSES_PER_USER) {
        throw new AppError(
          'BAD_REQUEST',
          400,
          `An address book holds at most ${MAX_ADDRESSES_PER_USER} addresses`,
        );
      }

      const isDefault = input.isDefault === true || total === 0;
      if (isDefault) await this.clearDefault(tx, userId);
      const [row] = await tx
        .insert(addresses)
        .values({ ...input, userId, isDefault })
        .returning();
      return toAddress(row);
    });
  }

  async update(userId: string, id: string, patch: UpdateAddressBody): Promise<Address> {
    return this.db.transaction(async (tx) => {
      await this.lockBook(tx, userId);
      const [current] = await tx
        .select({ isDefault: addresses.isDefault })
        .from(addresses)
        .where(and(eq(addresses.id, id), eq(addresses.userId, userId)));
      if (!current) throw addressNotFound();

      if (patch.isDefault === true && !current.isDefault) await this.clearDefault(tx, userId);
      const [row] = await tx
        .update(addresses)
        .set(patch)
        .where(and(eq(addresses.id, id), eq(addresses.userId, userId)))
        .returning();
      return toAddress(row);
    });
  }

  /** Deleting the default hands the role to the newest address left, so the book never has none. */
  async remove(userId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lockBook(tx, userId);
      const [removed] = await tx
        .delete(addresses)
        .where(and(eq(addresses.id, id), eq(addresses.userId, userId)))
        .returning({ isDefault: addresses.isDefault });
      if (!removed) throw addressNotFound();
      if (!removed.isDefault) return;

      const [next] = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(eq(addresses.userId, userId))
        .orderBy(desc(addresses.createdAt), desc(addresses.id))
        .limit(1);
      if (next)
        await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, next.id));
    });
  }

  private async lockBook(tx: Transaction, userId: string): Promise<void> {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
  }

  private async clearDefault(tx: Transaction, userId: string): Promise<void> {
    await tx
      .update(addresses)
      .set({ isDefault: false })
      .where(and(eq(addresses.userId, userId), eq(addresses.isDefault, true)));
  }
}

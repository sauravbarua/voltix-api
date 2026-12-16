import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { productVariants, stockMovements } from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';
import { mergeStockLines, type StockLine } from './stock-lines';

interface Movement {
  type: 'RECEIPT' | 'ADJUSTMENT';
  reason?: string;
  actorUserId?: string;
}

type ReceiptMeta = Omit<Movement, 'type'>;

/**
 * The only code that changes `product_variants.stock_available`. Every change writes its
 * movement in the same transaction, so the stock always equals the sum of the movements.
 * The database is the guard: a conditional UPDATE decides, never a read followed by a write.
 */
@Injectable()
export class InventoryService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Takes units out of the available stock for an order, all or nothing. It must run inside
   * the transaction that creates the order: if any line fails the caller's transaction is
   * rolled back, so no line stays reserved.
   */
  async reserve(lines: StockLine[], orderId: string, tx: Transaction): Promise<void> {
    const ordered = mergeStockLines(lines);
    for (const { variantId, quantity } of ordered) {
      // Concurrent callers queue on the row lock. Once the first commits, Postgres evaluates
      // the WHERE again against the new stock, so only as many callers as there are units win.
      const updated = await tx
        .update(productVariants)
        .set({ stockAvailable: sql`${productVariants.stockAvailable} - ${quantity}` })
        .where(
          and(
            eq(productVariants.id, variantId),
            eq(productVariants.isActive, true),
            gte(productVariants.stockAvailable, quantity),
          ),
        )
        .returning({ id: productVariants.id });
      if (updated.length === 0) throw await this.insufficientStock(variantId, tx);
    }
    await tx.insert(stockMovements).values(
      ordered.map(({ variantId, quantity }) => ({
        variantId,
        delta: -quantity,
        type: 'RESERVE' as const,
        orderId,
      })),
    );
  }

  /**
   * Gives back what an order still holds. It must run in the same transaction as the order's
   * conditional status change from PENDING_PAYMENT: only the caller that wins that change
   * gets here, so the stock is restored once even when the expiry job, a webhook and a
   * customer cancel race. The quantities come from the ledger (reserved minus already
   * released), so a repeated call after the fact restores nothing.
   */
  async release(orderId: string, tx: Transaction): Promise<void> {
    const held = await tx
      .select({
        variantId: stockMovements.variantId,
        quantity: sql<number>`-sum(${stockMovements.delta})::int`,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.orderId, orderId),
          inArray(stockMovements.type, ['RESERVE', 'RELEASE']),
        ),
      )
      .groupBy(stockMovements.variantId)
      .having(sql`sum(${stockMovements.delta}) < 0`)
      .orderBy(stockMovements.variantId);

    for (const { variantId, quantity } of held) {
      await tx
        .update(productVariants)
        .set({ stockAvailable: sql`${productVariants.stockAvailable} + ${quantity}` })
        .where(eq(productVariants.id, variantId));
    }
    if (held.length > 0) {
      await tx.insert(stockMovements).values(
        held.map(({ variantId, quantity }) => ({
          variantId,
          delta: quantity,
          type: 'RELEASE' as const,
          orderId,
        })),
      );
    }
  }

  /** Adds delivered units. Returns the new available stock. */
  receive(variantId: string, quantity: number, meta: ReceiptMeta = {}): Promise<number> {
    return this.db.transaction((tx) => this.receiveIn(variantId, quantity, tx, meta));
  }

  /** The same, inside the caller's transaction: a new variant and its opening stock commit together. */
  async receiveIn(
    variantId: string,
    quantity: number,
    tx: Transaction,
    meta: ReceiptMeta = {},
  ): Promise<number> {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'The received quantity must be a positive whole number',
      );
    }
    return this.change(variantId, quantity, { type: 'RECEIPT', ...meta }, tx);
  }

  /** Corrects the stock by a signed amount, with a reason. It cannot take the stock below zero. */
  async adjust(
    variantId: string,
    delta: number,
    reason: string,
    actorUserId?: string,
  ): Promise<number> {
    if (!Number.isInteger(delta) || delta === 0) {
      throw new AppError('VALIDATION_ERROR', 400, 'The adjustment must be a non-zero whole number');
    }
    if (reason.trim() === '') {
      throw new AppError('VALIDATION_ERROR', 400, 'An adjustment needs a reason');
    }
    return this.db.transaction((tx) =>
      this.change(variantId, delta, { type: 'ADJUSTMENT', reason: reason.trim(), actorUserId }, tx),
    );
  }

  private async change(
    variantId: string,
    delta: number,
    movement: Movement,
    tx: Transaction,
  ): Promise<number> {
    const [updated] = await tx
      .update(productVariants)
      .set({ stockAvailable: sql`${productVariants.stockAvailable} + ${delta}` })
      .where(
        and(
          eq(productVariants.id, variantId),
          gte(sql`${productVariants.stockAvailable} + ${delta}`, 0),
        ),
      )
      .returning({ stock: productVariants.stockAvailable });
    if (!updated) {
      const [current] = await tx
        .select({ stock: productVariants.stockAvailable })
        .from(productVariants)
        .where(eq(productVariants.id, variantId));
      if (!current) throw AppError.notFound('Variant not found');
      throw new AppError(
        'INSUFFICIENT_STOCK',
        409,
        'The adjustment would make the stock negative',
        {
          variantId,
          available: current.stock,
        },
      );
    }
    await tx.insert(stockMovements).values({
      variantId,
      delta,
      type: movement.type,
      reason: movement.reason ?? null,
      actorUserId: movement.actorUserId ?? null,
    });
    return updated.stock;
  }

  private async insufficientStock(variantId: string, tx: Transaction): Promise<AppError> {
    const [row] = await tx
      .select({ stock: productVariants.stockAvailable, isActive: productVariants.isActive })
      .from(productVariants)
      .where(eq(productVariants.id, variantId));
    // An inactive or unknown variant has nothing to sell.
    const available = row?.isActive ? row.stock : 0;
    return new AppError('INSUFFICIENT_STOCK', 409, 'Not enough stock for this variant', {
      variantId,
      available,
    });
  }
}

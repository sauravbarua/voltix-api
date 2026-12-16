import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, count, desc, eq, lte, ne } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import type { Database } from '../../database/database.type';
import { productVariants, products, stockMovements } from '../../database/schema';
import { LOW_STOCK_THRESHOLD } from '../inventory/availability';
import { InventoryService } from '../inventory/inventory.service';
import type { InventoryRow, Page, StockMovement } from './admin-catalog.types';
import type { InventoryQuery, MovementsQuery, StockChange } from './stock.body';

@Injectable()
export class InventoryAdminService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly inventory: InventoryService,
  ) {}

  async change(
    actorUserId: string,
    variantId: string,
    input: StockChange,
  ): Promise<{ variantId: string; stockAvailable: number }> {
    const stockAvailable =
      input.type === 'RECEIPT'
        ? await this.inventory.receive(variantId, input.quantity, {
            ...(input.reason ? { reason: input.reason } : {}),
            actorUserId,
          })
        : await this.inventory.adjust(variantId, input.delta, input.reason, actorUserId);
    return { variantId, stockAvailable };
  }

  async movements(variantId: string, query: MovementsQuery): Promise<Page<StockMovement>> {
    const [variant] = await this.db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.id, variantId));
    if (!variant) throw AppError.notFound('Variant not found');
    const where = eq(stockMovements.variantId, variantId);
    const [[{ total }], rows] = await Promise.all([
      this.db.select({ total: count() }).from(stockMovements).where(where),
      this.db
        .select()
        .from(stockMovements)
        .where(where)
        .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        delta: row.delta,
        type: row.type,
        reason: row.reason,
        orderId: row.orderId,
        actorUserId: row.actorUserId,
        createdAt: row.createdAt.toISOString(),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Variants on sale (active, product not archived), emptiest first. `lowStock` keeps the ones at or under the threshold. */
  async list(query: InventoryQuery): Promise<Page<InventoryRow>> {
    const where = and(
      eq(productVariants.isActive, true),
      ne(products.status, 'ARCHIVED'),
      query.lowStock ? lte(productVariants.stockAvailable, LOW_STOCK_THRESHOLD) : undefined,
    );
    const [[{ total }], rows] = await Promise.all([
      this.db
        .select({ total: count() })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .where(where),
      this.db
        .select({
          variantId: productVariants.id,
          sku: productVariants.sku,
          productId: products.id,
          productName: products.name,
          stockAvailable: productVariants.stockAvailable,
          isActive: productVariants.isActive,
        })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .where(where)
        .orderBy(asc(productVariants.stockAvailable), asc(productVariants.sku))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows, page: query.page, pageSize: query.pageSize, total };
  }
}

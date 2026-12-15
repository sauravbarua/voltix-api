import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app.config';
import type { Database } from '../../database/database.type';
import {
  attributeDefinitions,
  cartItems,
  carts,
  productImages,
  productVariants,
  products,
  variantAttributeValues,
} from '../../database/schema';
import type { Transaction } from '../../database/transaction.type';
import { variantLabels } from '../catalog/variant-label';
import { CategoriesService } from '../categories/categories.service';
import type { CategoryIndex } from '../categories/category-index';
import { buildCart, type CartLineRow } from './cart-lines';
import { hashCartToken, newCartToken } from './cart-token';
import { MAX_LINE_QUANTITY, NO_CART_ID } from './cart.constants';
import type { CartOwner } from './cart-owner';
import type { Cart } from './cart.types';

type Reader = Pick<Database, 'select'>;

/** A cart after a change, and the guest token the response must put in the cookie (null for a user). */
export interface CartChange {
  cart: Cart;
  guestToken: string | null;
}

interface CartTarget {
  cartId: string;
  guestToken: string | null;
}

interface VariantForCart {
  stockAvailable: number;
}

const itemNotFound = () => AppError.notFound('Cart item not found');

/**
 * The cart of a guest or a user. It never reserves stock: stock is checked here only so that
 * the customer hears about a shortage early, and is decided for good at checkout.
 */
@Injectable()
export class CartService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly categories: CategoriesService,
    private readonly config: AppConfig,
  ) {}

  async get(owner: CartOwner): Promise<Cart> {
    return this.load((await this.findCartId(this.db, owner)) ?? null);
  }

  /**
   * The user's cart as checkout must see it, inside the checkout transaction. The cart row is
   * locked without waiting, so a user's checkouts run one at a time and a second one is refused
   * at once (a Postgres 55P03 error). NO KEY UPDATE keeps adding to the cart possible.
   * The category index is passed in: loading it here would take a second connection while this
   * transaction holds one, and enough parallel checkouts would then wait for each other forever.
   */
  async lockForCheckout(tx: Transaction, userId: string, index: CategoryIndex): Promise<Cart> {
    const [cart] = await tx
      .select({ id: carts.id })
      .from(carts)
      .where(eq(carts.userId, userId))
      .for('no key update', { noWait: true });
    return this.load(cart?.id ?? null, tx, index);
  }

  /** Adds units to a line, or starts it. The line is capped at 10 units. */
  async add(owner: CartOwner, input: { variantId: string; quantity: number }): Promise<CartChange> {
    const index = await this.categories.loadIndex();
    const target = await this.db.transaction(async (tx) => {
      const variant = await this.sellableVariant(tx, input.variantId, index);
      const found = await this.ensureCart(tx, owner);
      // One statement, so parallel adds of the same variant never lose one another's units.
      const [line] = await tx
        .insert(cartItems)
        .values({
          cartId: found.cartId,
          variantId: input.variantId,
          quantity: input.quantity,
          priceAtAddCents: variant.priceCents,
        })
        .onConflictDoUpdate({
          target: [cartItems.cartId, cartItems.variantId],
          set: {
            quantity: sql`least(${MAX_LINE_QUANTITY}::int, ${cartItems.quantity} + ${input.quantity}::int)`,
            // Adding more shows the customer the current price, so any price notice is cleared.
            priceAtAddCents: variant.priceCents,
            updatedAt: new Date(),
          },
        })
        .returning({ quantity: cartItems.quantity });
      // Rolls the transaction back, so a refused add leaves the cart as it was.
      if (line.quantity > variant.stockAvailable) throw insufficientStock(input.variantId, variant);
      return found;
    });
    return { cart: await this.load(target.cartId), guestToken: target.guestToken };
  }

  async setQuantity(owner: CartOwner, itemId: string, quantity: number): Promise<CartChange> {
    const index = await this.categories.loadIndex();
    const target = await this.db.transaction(async (tx) => {
      const found = await this.touchExisting(tx, owner);
      if (!found) throw itemNotFound();
      const [item] = await tx
        .select({ variantId: cartItems.variantId })
        .from(cartItems)
        .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, found.cartId)));
      if (!item) throw itemNotFound();

      const variant = await this.sellableVariant(tx, item.variantId, index);
      if (quantity > variant.stockAvailable) throw insufficientStock(item.variantId, variant);
      await tx.update(cartItems).set({ quantity }).where(eq(cartItems.id, itemId));
      return found;
    });
    return { cart: await this.load(target.cartId), guestToken: target.guestToken };
  }

  async remove(owner: CartOwner, itemId: string): Promise<CartChange> {
    const target = await this.db.transaction(async (tx) => {
      const found = await this.touchExisting(tx, owner);
      if (!found) throw itemNotFound();
      const removed = await tx
        .delete(cartItems)
        .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, found.cartId)))
        .returning({ id: cartItems.id });
      if (removed.length === 0) throw itemNotFound();
      return found;
    });
    return { cart: await this.load(target.cartId), guestToken: target.guestToken };
  }

  /**
   * At login: the guest's lines join the user's cart (quantities added, capped at 10), then the
   * guest cart is deleted. The guest row is locked first, so two logins with the same cookie
   * cannot both copy it.
   */
  async mergeGuestCart(userId: string, token: string | undefined): Promise<void> {
    if (!token) return;
    await this.db.transaction(async (tx) => {
      const [guest] = await tx
        .select({ id: carts.id })
        .from(carts)
        .where(and(eq(carts.guestTokenHash, hashCartToken(token)), gt(carts.expiresAt, sql`now()`)))
        .for('update');
      if (!guest) return;

      const own = await this.ensureUserCart(tx, userId);
      // The user's own price_at_add stays: the notice keeps comparing with what they first saw.
      await tx.execute(sql`
        insert into cart_items (cart_id, variant_id, quantity, price_at_add_cents)
        select ${own}::uuid, variant_id, quantity, price_at_add_cents
        from cart_items where cart_id = ${guest.id}::uuid
        on conflict (cart_id, variant_id) do update
        set quantity = least(${MAX_LINE_QUANTITY}::int, cart_items.quantity + excluded.quantity),
            updated_at = now()
      `);
      await tx.delete(carts).where(eq(carts.id, guest.id));
    });
  }

  private async findCartId(reader: Reader, owner: CartOwner): Promise<string | undefined> {
    if (owner.kind === 'user') {
      const [cart] = await reader
        .select({ id: carts.id })
        .from(carts)
        .where(eq(carts.userId, owner.userId));
      return cart?.id;
    }
    if (!owner.token) return undefined;
    const [cart] = await reader
      .select({ id: carts.id })
      .from(carts)
      .where(
        and(eq(carts.guestTokenHash, hashCartToken(owner.token)), gt(carts.expiresAt, sql`now()`)),
      );
    return cart?.id;
  }

  private async ensureUserCart(tx: Transaction, userId: string): Promise<string> {
    await tx.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
    const [cart] = await tx.select({ id: carts.id }).from(carts).where(eq(carts.userId, userId));
    return cart.id;
  }

  /** The owner's cart for a change, created when it does not exist yet. A guest's expiry slides forward. */
  private async ensureCart(tx: Transaction, owner: CartOwner): Promise<CartTarget> {
    if (owner.kind === 'user') {
      return { cartId: await this.ensureUserCart(tx, owner.userId), guestToken: null };
    }
    const existing = await this.touchExisting(tx, owner);
    if (existing) return existing;

    const token = newCartToken();
    const [created] = await tx
      .insert(carts)
      .values({ guestTokenHash: hashCartToken(token), expiresAt: this.expiry() })
      .returning({ id: carts.id });
    return { cartId: created.id, guestToken: token };
  }

  /** The owner's cart if it exists; a guest's expiry slides forward, so a cart in use does not expire. */
  private async touchExisting(tx: Transaction, owner: CartOwner): Promise<CartTarget | undefined> {
    if (owner.kind === 'user') {
      const cartId = await this.findCartId(tx, owner);
      return cartId ? { cartId, guestToken: null } : undefined;
    }
    if (!owner.token) return undefined;
    const [cart] = await tx
      .update(carts)
      .set({ expiresAt: this.expiry() })
      .where(
        and(eq(carts.guestTokenHash, hashCartToken(owner.token)), gt(carts.expiresAt, sql`now()`)),
      )
      .returning({ id: carts.id });
    return cart ? { cartId: cart.id, guestToken: owner.token } : undefined;
  }

  private expiry() {
    return sql`now() + make_interval(days => ${this.config.cartTtlDays})`;
  }

  /** The variant with its current price and stock, or the reason it cannot be bought. */
  private async sellableVariant(
    reader: Reader,
    variantId: string,
    index: CategoryIndex,
  ): Promise<VariantForCart & { priceCents: number }> {
    const [row] = await reader
      .select({
        priceCents: productVariants.priceCents,
        stockAvailable: productVariants.stockAvailable,
        isActive: productVariants.isActive,
        status: products.status,
        categoryId: products.categoryId,
      })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(productVariants.id, variantId));
    if (!row) throw AppError.notFound('Variant not found');
    if (!row.isActive || row.status !== 'ACTIVE' || !index.isVisible(row.categoryId)) {
      throw new AppError('VARIANT_UNAVAILABLE', 409, 'This variant is not available', {
        variantId,
      });
    }
    return row;
  }

  /** `null` is a visitor who has no cart yet: an empty cart, nothing stored. */
  private async load(
    cartId: string | null,
    reader: Reader = this.db,
    known?: CategoryIndex,
  ): Promise<Cart> {
    const shipping = {
      shippingFeeCents: this.config.shippingFeeCents,
      freeShippingThresholdCents: this.config.freeShippingThresholdCents,
    };
    const empty = { rows: [], images: [], labels: new Map<string, string>(), shipping };
    if (cartId === null) return buildCart({ id: NO_CART_ID, ...empty });

    const index = known ?? (await this.categories.loadIndex());
    const found = await reader
      .select({
        id: cartItems.id,
        quantity: cartItems.quantity,
        priceAtAddCents: cartItems.priceAtAddCents,
        variantId: productVariants.id,
        sku: productVariants.sku,
        priceCents: productVariants.priceCents,
        compareAtPriceCents: productVariants.compareAtPriceCents,
        stockAvailable: productVariants.stockAvailable,
        isActive: productVariants.isActive,
        productId: products.id,
        productName: products.name,
        productSlug: products.slug,
        status: products.status,
        categoryId: products.categoryId,
      })
      .from(cartItems)
      .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(cartItems.cartId, cartId))
      .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
    if (found.length === 0) return buildCart({ id: cartId, ...empty });

    const rows: CartLineRow[] = found.map((row) => ({
      id: row.id,
      quantity: row.quantity,
      priceAtAddCents: row.priceAtAddCents,
      variantId: row.variantId,
      sku: row.sku,
      priceCents: row.priceCents,
      compareAtPriceCents: row.compareAtPriceCents,
      stockAvailable: row.stockAvailable,
      productId: row.productId,
      productName: row.productName,
      productSlug: row.productSlug,
      sellable: row.isActive && row.status === 'ACTIVE' && index.isVisible(row.categoryId),
    }));
    const [images, values] = await Promise.all([
      reader
        .select({
          productId: productImages.productId,
          variantId: productImages.variantId,
          publicId: productImages.publicId,
          alt: productImages.alt,
        })
        .from(productImages)
        .where(inArray(productImages.productId, [...new Set(rows.map((row) => row.productId))]))
        .orderBy(asc(productImages.position), asc(productImages.id)),
      reader
        .select({
          variantId: variantAttributeValues.variantId,
          type: attributeDefinitions.type,
          unit: attributeDefinitions.unit,
          position: attributeDefinitions.position,
          valueNumber: variantAttributeValues.valueNumber,
          valueText: variantAttributeValues.valueText,
          valueBoolean: variantAttributeValues.valueBoolean,
        })
        .from(variantAttributeValues)
        .innerJoin(
          attributeDefinitions,
          eq(attributeDefinitions.id, variantAttributeValues.attributeDefinitionId),
        )
        .where(
          inArray(
            variantAttributeValues.variantId,
            rows.map((row) => row.variantId),
          ),
        ),
    ]);
    return buildCart({ id: cartId, rows, images, labels: variantLabels(values), shipping });
  }
}

function insufficientStock(variantId: string, variant: VariantForCart): AppError {
  return new AppError('INSUFFICIENT_STOCK', 409, 'Not enough stock for this variant', {
    variantId,
    available: variant.stockAvailable,
  });
}

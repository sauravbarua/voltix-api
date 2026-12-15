import type { Database } from '../../src/database/database.type';
import { addresses, cartItems, carts } from '../../src/database/schema';

export type AddressRow = typeof addresses.$inferSelect;

export async function createAddress(db: Database, userId: string): Promise<AddressRow> {
  const [address] = await db
    .insert(addresses)
    .values({
      userId,
      label: 'Maison',
      firstName: 'Camille',
      lastName: 'Martin',
      line1: '12 rue de la Paix',
      line2: null,
      postalCode: '75002',
      city: 'Paris',
      phone: '+33612345678',
      isDefault: true,
    })
    .returning();
  return address;
}

/** The user's cart with these lines, as `POST /cart/items` would have left it. */
export async function fillCart(
  db: Database,
  userId: string,
  lines: { variantId: string; quantity: number; priceCents: number }[],
): Promise<void> {
  const [cart] = await db
    .insert(carts)
    .values({ userId })
    .onConflictDoUpdate({ target: carts.userId, set: { updatedAt: new Date() } })
    .returning({ id: carts.id });
  await db.insert(cartItems).values(
    lines.map((line) => ({
      cartId: cart.id,
      variantId: line.variantId,
      quantity: line.quantity,
      priceAtAddCents: line.priceCents,
    })),
  );
}

import { eq } from 'drizzle-orm';
import request from 'supertest';
import { carts } from '../../src/database/schema';
import { GoogleIdentity } from '../../src/modules/auth/google/google-identity';
import { hashCartToken } from '../../src/modules/cart/cart-token';
import type { Cart } from '../../src/modules/cart/cart.types';
import { createUser, createVariant } from '../factories';
import { unique } from '../factories/unique';
import { authHeaders } from '../helpers/auth';
import { cookieNamed, parseSetCookies } from '../helpers/cookies';
import { FakeGoogleIdentity, googleProfile } from '../helpers/fake-google';
import { startGoogleFlow } from '../helpers/google-flow';
import { startTestApp, type TestApp } from '../helpers/test-app';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct-horse-battery';

// Login and the Google callback are throttled to 10 a minute each: this file makes 8 and 1.
describe('guest cart merge at login', () => {
  let testApp: TestApp;
  const google = new FakeGoogleIdentity();
  const http = () => request(testApp.app.getHttpServer());
  const cartCookie = (response: { headers: Record<string, unknown> }) =>
    cookieNamed(response.headers['set-cookie'] as string[], 'cart_token');

  const addAsGuest = (variantId: string, quantity: number, token?: string) => {
    const call = http().post('/api/v1/cart/items').send({ variantId, quantity });
    return token ? call.set('Cookie', `cart_token=${token}`).set('Origin', ORIGIN) : call;
  };
  const guestWith = async (variantId: string, quantity: number) => {
    const response = await addAsGuest(variantId, quantity).expect(201);
    return cartCookie(response).value;
  };
  const login = (email: string, password: string, cartToken?: string) => {
    const call = http().post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email, password });
    return cartToken ? call.set('Cookie', `cart_token=${cartToken}`) : call;
  };
  const userCart = async (userId: string) => {
    const [row] = await testApp.db.select().from(carts).where(eq(carts.userId, userId));
    return row;
  };
  const cartAsUser = async (userId: string) =>
    (
      await http()
        .get('/api/v1/cart')
        .set(await authHeaders({ id: userId, role: 'CUSTOMER' }))
        .expect(200)
    ).body as Cart;
  const guestCartExists = async (token: string) =>
    (
      await testApp.db
        .select()
        .from(carts)
        .where(eq(carts.guestTokenHash, hashCartToken(token)))
    ).length > 0;

  beforeAll(async () => {
    testApp = await startTestApp((builder) =>
      builder.overrideProvider(GoogleIdentity).useValue(google),
    );
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('adds the quantities (capped at 10), deletes the guest cart and clears the cookie', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const shared = await createVariant(testApp.db, { stock: 50 });
    const onlyUser = await createVariant(testApp.db, { stock: 50 });
    const onlyGuest = await createVariant(testApp.db, { stock: 50 });
    await http()
      .post('/api/v1/cart/items')
      .set(await authHeaders(user))
      .send({ variantId: shared.id, quantity: 4 })
      .expect(201);
    await http()
      .post('/api/v1/cart/items')
      .set(await authHeaders(user))
      .send({ variantId: onlyUser.id })
      .expect(201);
    const token = await guestWith(shared.id, 8);
    await addAsGuest(onlyGuest.id, 2, token).expect(201);

    const response = await login(user.email, PASSWORD, token).expect(200);

    const cleared = cartCookie(response);
    expect(cleared.value).toBe('');
    expect(cleared.attributes).toMatchObject({ path: '/', httponly: true, samesite: 'Lax' });
    expect(await guestCartExists(token)).toBe(false);
    const quantities = new Map(
      (await cartAsUser(user.id)).lines.map((line) => [line.variantId, line.quantity]),
    );
    expect(quantities).toEqual(
      new Map([
        [shared.id, 10],
        [onlyUser.id, 1],
        [onlyGuest.id, 2],
      ]),
    );
  });

  it('gives a user with no cart the guest lines', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const variant = await createVariant(testApp.db, { stock: 10 });
    const token = await guestWith(variant.id, 3);

    await login(user.email, PASSWORD, token).expect(200);

    expect((await cartAsUser(user.id)).lines).toMatchObject([
      { variantId: variant.id, quantity: 3 },
    ]);
  });

  it('clears a cookie that matches no cart, and leaves the user cart alone', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const variant = await createVariant(testApp.db, { stock: 10 });
    await http()
      .post('/api/v1/cart/items')
      .set(await authHeaders(user))
      .send({ variantId: variant.id })
      .expect(201);

    const response = await login(user.email, PASSWORD, 'garbage').expect(200);

    expect(cartCookie(response).value).toBe('');
    expect((await cartAsUser(user.id)).lines).toMatchObject([{ quantity: 1 }]);
  });

  it('sets no cart cookie when the browser had none', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });

    const response = await login(user.email, PASSWORD).expect(200);

    expect(
      parseSetCookies(response.headers['set-cookie']).map((cookie) => cookie.name),
    ).not.toContain('cart_token');
    expect(await userCart(user.id)).toBeUndefined(); // nothing to merge: no cart is made
  });

  it('keeps the guest cart and the cookie when the login fails', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const variant = await createVariant(testApp.db, { stock: 10 });
    const token = await guestWith(variant.id, 2);

    const response = await login(user.email, 'wrong-password-123', token).expect(401);

    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await guestCartExists(token)).toBe(true);
    expect(await userCart(user.id)).toBeUndefined();
  });

  it('merges once when two logins with the same cookie arrive together', async () => {
    const user = await createUser(testApp.db, { password: PASSWORD });
    const variant = await createVariant(testApp.db, { stock: 10 });
    const token = await guestWith(variant.id, 2);

    const [a, b] = await Promise.all([
      login(user.email, PASSWORD, token),
      login(user.email, PASSWORD, token),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await cartAsUser(user.id)).lines).toMatchObject([
      { variantId: variant.id, quantity: 2 },
    ]);
  });

  it('merges at the Google callback too', async () => {
    const profile = googleProfile();
    const variant = await createVariant(testApp.db, { stock: 10 });
    const token = await guestWith(variant.id, 2);
    const flow = await startGoogleFlow(testApp.app, true);
    const code = unique('google-code');
    google.approve(code, flow.challenge, profile);

    const response = await http()
      .post('/api/v1/auth/google/callback')
      .set('Origin', ORIGIN)
      .set('Cookie', [`oauth_state=${flow.stateCookie}`, `cart_token=${token}`])
      .send({ code, state: flow.state })
      .expect(200);

    const user = (response.body as { user: { id: string } }).user;
    expect(cartCookie(response).value).toBe('');
    expect(await guestCartExists(token)).toBe(false);
    expect((await cartAsUser(user.id)).lines).toMatchObject([
      { variantId: variant.id, quantity: 2 },
    ]);
  });
});

import { eq } from 'drizzle-orm';
import request from 'supertest';
import { addresses } from '../../src/database/schema';
import type { Address } from '../../src/modules/addresses/address.types';
import { MAX_ADDRESSES_PER_USER } from '../../src/modules/addresses/addresses.service';
import { createTestUser, authHeaders } from '../helpers/auth';
import { startTestApp, type TestApp } from '../helpers/test-app';

type ErrorBody = { code: string; details?: { path: string }[] };
type ListBody = { items: Address[] };

const newAddress = (overrides: object = {}) => ({
  label: 'Maison',
  firstName: 'Camille',
  lastName: 'Martin',
  line1: '12 rue de la Paix',
  line2: null,
  postalCode: '75002',
  city: 'Paris',
  phone: '06 12 34 56 78',
  ...overrides,
});

// The whole app shares one throttle budget of 100 requests a minute: this file stays well under it.
describe('address book', () => {
  let testApp: TestApp;
  const http = () => request(testApp.app.getHttpServer());

  /** A customer with a Bearer header, and the calls that user makes. */
  async function customer() {
    const user = await createTestUser(testApp.db);
    const headers = await authHeaders(user);
    return {
      user,
      list: async () =>
        ((await http().get('/api/v1/me/addresses').set(headers).expect(200)).body as ListBody)
          .items,
      create: (body: object = newAddress()) =>
        http().post('/api/v1/me/addresses').set(headers).send(body),
      update: (id: string, body: object) =>
        http().patch(`/api/v1/me/addresses/${id}`).set(headers).send(body),
      remove: (id: string) => http().delete(`/api/v1/me/addresses/${id}`).set(headers),
    };
  }
  type Customer = Awaited<ReturnType<typeof customer>>;

  const created = async (who: Customer, body?: object) =>
    (await who.create(body).expect(201)).body as Address;
  const defaultsOf = async (userId: string) =>
    testApp.db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, userId))
      .then((rows) => rows.filter((row) => row.isDefault));

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('needs a login on every route', async () => {
    const id = 'b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90';
    await http().get('/api/v1/me/addresses').expect(401);
    await http().post('/api/v1/me/addresses').send(newAddress()).expect(401);
    await http().patch(`/api/v1/me/addresses/${id}`).send({ city: 'Lyon' }).expect(401);
    await http().delete(`/api/v1/me/addresses/${id}`).expect(401);
  });

  it('starts empty, and the first address becomes the default whatever the request says', async () => {
    const who = await customer();
    expect(await who.list()).toEqual([]);

    const first = await created(who, newAddress({ isDefault: false }));

    expect(first).toEqual({
      id: expect.any(String) as string,
      label: 'Maison',
      firstName: 'Camille',
      lastName: 'Martin',
      line1: '12 rue de la Paix',
      line2: null,
      postalCode: '75002',
      city: 'Paris',
      country: 'FR',
      phone: '+33612345678',
      isDefault: true,
    });
    expect(await who.list()).toEqual([first]);
  });

  it('keeps the default when a second address is added, and moves it when the new one asks for it', async () => {
    const who = await customer();
    const first = await created(who);
    const second = await created(
      who,
      newAddress({ label: 'Bureau', city: 'Lyon', postalCode: '69003' }),
    );
    expect([first.isDefault, second.isDefault]).toEqual([true, false]);

    const third = await created(who, newAddress({ label: 'Parents', isDefault: true }));

    expect(third.isDefault).toBe(true);
    const book = await who.list();
    expect(book.map((address) => address.id)).toEqual([third.id, second.id, first.id]); // default first, then newest
    expect(book.filter((address) => address.isDefault)).toHaveLength(1);
  });

  it('changes only the fields that are sent, normalizes them, and null clears the label and the second line', async () => {
    const who = await customer();
    const address = await created(who, newAddress({ line2: 'Bâtiment B' }));

    const edited = (
      await who
        .update(address.id, { city: ' Lyon ', postalCode: '69003', phone: '01.23.45.67.89' })
        .expect(200)
    ).body as Address;
    expect(edited).toEqual({
      ...address,
      city: 'Lyon',
      postalCode: '69003',
      phone: '+33123456789',
    });

    const cleared = (await who.update(address.id, { label: null, line2: '' }).expect(200))
      .body as Address;
    expect(cleared).toMatchObject({ label: null, line2: null, city: 'Lyon' });
  });

  it('moves the default when an address is edited to be the default, and refuses to turn it off', async () => {
    const who = await customer();
    const first = await created(who);
    const second = await created(who);

    const promoted = (await who.update(second.id, { isDefault: true }).expect(200)).body as Address;
    expect(promoted.isDefault).toBe(true);
    expect((await who.list()).find((address) => address.id === first.id)?.isDefault).toBe(false);

    const refused = await who.update(second.id, { isDefault: false }).expect(400);
    expect((refused.body as ErrorBody).code).toBe('VALIDATION_ERROR');
    expect(await defaultsOf(who.user.id)).toHaveLength(1);
  });

  it('keeps one customer out of another one’s book: 404, and nothing changes', async () => {
    const owner = await customer();
    const stranger = await customer();
    const address = await created(owner);

    const edit = await stranger.update(address.id, { city: 'Marseille' }).expect(404);
    const remove = await stranger.remove(address.id).expect(404);

    expect((edit.body as ErrorBody).code).toBe('NOT_FOUND');
    expect((remove.body as ErrorBody).code).toBe('NOT_FOUND');
    expect(await stranger.list()).toEqual([]);
    expect(await owner.list()).toEqual([address]);
  });

  it('deleting the default hands it to the newest address left, and the last delete empties the book', async () => {
    const who = await customer();
    const first = await created(who);
    const second = await created(who);
    const third = await created(who);

    await who.remove(second.id).expect(204); // not the default: nothing moves
    expect((await who.list()).map((address) => [address.id, address.isDefault])).toEqual([
      [first.id, true],
      [third.id, false],
    ]);

    await who.remove(first.id).expect(204);
    expect((await who.list()).map((address) => [address.id, address.isDefault])).toEqual([
      [third.id, true],
    ]);

    await who.remove(third.id).expect(204);
    expect(await who.list()).toEqual([]);
    const again = await who.remove(third.id).expect(404);
    expect((again.body as ErrorBody).code).toBe('NOT_FOUND');
  });

  it('answers 400 with the fields at fault for a bad postal code, phone or country, and stores nothing', async () => {
    const who = await customer();
    const invalid: [string, object][] = [
      ['postalCode', newAddress({ postalCode: '97100' })],
      ['postalCode', newAddress({ postalCode: '7500' })],
      ['phone', newAddress({ phone: '+44 7911 123456' })],
      ['country', newAddress({ country: 'BE' })],
      ['firstName', newAddress({ firstName: '   ' })],
    ];
    for (const [field, body] of invalid) {
      const response = await who.create(body).expect(400);
      const error = response.body as ErrorBody;
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.details?.map((detail) => detail.path)).toContain(field);
    }
    await who.update('b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90', {}).expect(400);
    await http()
      .patch('/api/v1/me/addresses/not-a-uuid')
      .set(await authHeaders(who.user))
      .send({ city: 'Lyon' })
      .expect(400);
    expect(await who.list()).toEqual([]);
  });

  it('ignores a user id or an id in the body: the book is always the token’s', async () => {
    const who = await customer();
    const other = await customer();

    const address = await created(
      who,
      newAddress({ userId: other.user.id, id: 'b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90' }),
    );

    expect(address.id).not.toBe('b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90');
    expect(await who.list()).toHaveLength(1);
    expect(await other.list()).toEqual([]);
  });

  it('holds at most ten addresses, even when twelve are added at the same time, with exactly one default', async () => {
    const who = await customer();

    const results = await Promise.all(Array.from({ length: 12 }, () => who.create()));

    const statuses = results.map((response) => response.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(MAX_ADDRESSES_PER_USER);
    expect(statuses.filter((status) => status === 400)).toHaveLength(2);
    const refused = results.find((response) => response.status === 400);
    expect((refused?.body as ErrorBody).code).toBe('BAD_REQUEST');
    expect(await who.list()).toHaveLength(MAX_ADDRESSES_PER_USER);
    expect(await defaultsOf(who.user.id)).toHaveLength(1);
  });

  it('leaves exactly one default when several addresses ask to be the default at the same time', async () => {
    const who = await customer();
    const book = [await created(who), await created(who), await created(who), await created(who)];

    const results = await Promise.all(
      book.map((address) => who.update(address.id, { isDefault: true })),
    );

    expect(results.map((response) => response.status)).toEqual([200, 200, 200, 200]);
    expect(await defaultsOf(who.user.id)).toHaveLength(1);
  });
});

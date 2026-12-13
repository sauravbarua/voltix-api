import { eq } from 'drizzle-orm';
import request from 'supertest';
import { users } from '../../src/database/schema';
import { authHeaders, createTestUser } from '../helpers/auth';
import { startTestApp, type TestApp } from '../helpers/test-app';

type ErrorBody = { code: string; details?: { path: string }[] };
type MeBody = {
  user: {
    id: string;
    email: string;
    role: string;
    firstName: string;
    lastName: string;
    phone: string | null;
  };
};

describe('PATCH /me', () => {
  let testApp: TestApp;
  const http = () => request(testApp.app.getHttpServer());

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('changes the name and the phone, stores the phone in international form, and GET /me shows it', async () => {
    const user = await createTestUser(testApp.db);
    const headers = await authHeaders(user);

    const response = await http()
      .patch('/api/v1/me')
      .set(headers)
      .send({ firstName: '  Léa ', lastName: 'Durand', phone: '06 12 34 56 78' })
      .expect(200);

    expect((response.body as MeBody).user).toMatchObject({
      id: user.id,
      email: user.email,
      role: 'CUSTOMER',
      firstName: 'Léa',
      lastName: 'Durand',
      phone: '+33612345678',
    });
    const me = await http().get('/api/v1/me').set(headers).expect(200);
    expect((me.body as MeBody).user.phone).toBe('+33612345678');
  });

  it('changes only the fields that are sent, and null removes the phone', async () => {
    const user = await createTestUser(testApp.db);
    const headers = await authHeaders(user);
    await http().patch('/api/v1/me').set(headers).send({ phone: '+33 1 23 45 67 89' }).expect(200);

    const named = await http()
      .patch('/api/v1/me')
      .set(headers)
      .send({ firstName: 'Zoé' })
      .expect(200);
    expect((named.body as MeBody).user).toMatchObject({
      firstName: 'Zoé',
      lastName: 'Customer',
      phone: '+33123456789',
    });

    const cleared = await http().patch('/api/v1/me').set(headers).send({ phone: null }).expect(200);
    expect((cleared.body as MeBody).user.phone).toBeNull();
  });

  it('ignores email, role and anything else it does not own', async () => {
    const user = await createTestUser(testApp.db);
    await http()
      .patch('/api/v1/me')
      .set(await authHeaders(user))
      .send({ firstName: 'Zoé', email: 'taken@example.test', role: 'ADMIN', emailVerifiedAt: null })
      .expect(200);

    const [row] = await testApp.db.select().from(users).where(eq(users.id, user.id));
    expect(row).toMatchObject({ email: user.email, role: 'CUSTOMER', firstName: 'Zoé' });
    expect(row.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it('answers 400 for an empty body, a blank name and a phone that is not French', async () => {
    const headers = await authHeaders(await createTestUser(testApp.db));
    for (const body of [
      {},
      { firstName: '   ' },
      { phone: '12345' },
      { phone: '+44 7911 123456' },
    ]) {
      const response = await http().patch('/api/v1/me').set(headers).send(body).expect(400);
      expect((response.body as ErrorBody).code).toBe('VALIDATION_ERROR');
    }
  });

  it('needs a login', async () => {
    const response = await http().patch('/api/v1/me').send({ firstName: 'Zoé' }).expect(401);
    expect((response.body as ErrorBody).code).toBe('UNAUTHORIZED');
  });
});

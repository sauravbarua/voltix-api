import request from 'supertest';
import { startTestApp, type TestApp } from '../helpers/test-app';

// Every endpoint that existed before auth must stay open. A route that loses @Public() would answer 401.
const PUBLIC_GET_ENDPOINTS = [
  '/health',
  '/home',
  '/categories/tree',
  '/categories/smartphones',
  '/brands',
  '/brands/apple',
  '/products',
  '/products?q=ipone',
  '/products/compare?slugs=iphone-17-pro,iphone-17-pro-max',
  '/products/iphone-17-pro',
  '/products/iphone-17-pro/related',
  '/products/iphone-17-pro/reviews',
  '/search/suggestions?q=iph',
  '/sitemap',
];

describe('public endpoints stay public', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it.each(PUBLIC_GET_ENDPOINTS)('GET %s needs no credentials', async (path) => {
    const response = await request(testApp.app.getHttpServer()).get(`/api/v1${path}`);
    expect(response.status).toBeLessThan(400);
  });

  it('GET /me, the only protected route so far, answers 401', async () => {
    await request(testApp.app.getHttpServer()).get('/api/v1/me').expect(401);
  });
});

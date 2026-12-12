import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { AppConfig } from '../../src/config/app.config';
import { configureApp } from '../../src/configure-app';

describe('application wiring', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'test',
      PORT: '4000',
      WEB_ORIGIN: 'http://localhost:3000',
      SWAGGER_ENABLED: 'false',
      // Port 1 is closed on purpose: this suite needs no running database or Redis.
      DATABASE_URL: 'postgres://voltix:voltix@127.0.0.1:1/voltix',
      REDIS_URL: 'redis://127.0.0.1:1',
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, app.get(AppConfig));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves health under /api/v1 and reports a dead database', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(503);
  });

  it('has no unprefixed route and no docs when disabled', async () => {
    await request(app.getHttpServer()).get('/health').expect(404);
    await request(app.getHttpServer()).get('/api/docs').expect(404);
  });

  it('sets helmet and CORS headers', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
});

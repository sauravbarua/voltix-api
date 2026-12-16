import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { AppConfig } from '../../src/config/app.config';
import { configureApp } from '../../src/configure-app';
import { startTestDatabase } from './test-database';
import { startTestRedis } from './test-redis';

export interface TestApp {
  app: NestExpressApplication;
  db: ReturnType<typeof drizzle>;
  getJson: <T>(
    path: string,
    status?: number,
  ) => Promise<{ body: T; headers: Record<string, string> }>;
  stop: () => Promise<void>;
}

/**
 * The whole application on a throwaway database (real migrations and seed) and a throwaway Redis.
 * `override` replaces providers, for the parts that must never reach the outside world (Google).
 */
export async function startTestApp(
  override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<TestApp> {
  const [database, redis] = await Promise.all([startTestDatabase(), startTestRedis()]);
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: '4000',
    WEB_ORIGIN: 'http://localhost:3000',
    SWAGGER_ENABLED: 'false',
    DATABASE_URL: database.url,
    REDIS_URL: redis.url,
  });
  const moduleRef = await override(Test.createTestingModule({ imports: [AppModule] })).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
  configureApp(app, app.get(AppConfig));
  await app.init();
  const db = drizzle(database.url);
  // The container stops while idle connections close; without a listener the pool's `error` event is thrown.
  db.$client.on('error', () => undefined);

  return {
    app,
    db,
    async getJson<T>(path: string, status = 200) {
      const response = await request(app.getHttpServer()).get(`/api/v1${path}`);
      if (response.status !== status) {
        throw new Error(`GET ${path} -> ${response.status} ${response.text}`);
      }
      return { body: response.body as T, headers: response.headers };
    },
    async stop() {
      await app.close();
      await db.$client.end();
      await Promise.all([database.stop(), redis.stop()]);
    },
  };
}

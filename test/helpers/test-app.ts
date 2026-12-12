import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { AppConfig } from '../../src/config/app.config';
import { configureApp } from '../../src/configure-app';
import { startTestDatabase, type TestDatabase } from './test-database';

export interface TestApp {
  app: NestExpressApplication;
  db: ReturnType<typeof drizzle>;
  getJson: <T>(
    path: string,
    status?: number,
  ) => Promise<{ body: T; headers: Record<string, string> }>;
  stop: () => Promise<void>;
}

/** The whole application on a throwaway database that has the real migrations and the seed. */
export async function startTestApp(): Promise<TestApp> {
  const database: TestDatabase = await startTestDatabase();
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: '4000',
    WEB_ORIGIN: 'http://localhost:3000',
    SWAGGER_ENABLED: 'false',
    DATABASE_URL: database.url,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app, app.get(AppConfig));
  await app.init();
  const db = drizzle(database.url);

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
      await database.stop();
    },
  };
}

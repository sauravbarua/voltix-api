import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Pool } from 'pg';
import { testConfig } from '../../test/helpers/test-config';
import { AppConfig } from '../config/app.config';
import { AppConfigModule } from '../config/config.module';
import { DatabaseModule } from './database.module';

// `@nestjs/drizzle` attaches these listeners, not our code. The tests fail if an upgrade, or a
// change to how the pool is built, loses them: the process would then exit on a dropped connection.
describe('database pool errors', () => {
  let moduleRef: TestingModule;
  let pool: Pool;

  // The pool connects on its first query, so no database is needed here.
  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppConfigModule, DatabaseModule] })
      .overrideProvider(AppConfig)
      .useValue(testConfig())
      .compile();
    pool = moduleRef.get<{ $client: Pool }>(getDrizzleToken()).$client;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await moduleRef.close();
  });

  it('logs the loss of an idle connection instead of throwing', () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    expect(() => pool.emit('error', new Error('terminating connection'))).not.toThrow();
    expect(log).toHaveBeenCalledWith('Database connection error', expect.any(String));
  });

  it('logs the loss of a connection in use, as during a transaction', () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const connection = new EventEmitter();
    pool.emit('acquire', connection);

    expect(() => connection.emit('error', new Error('terminating connection'))).not.toThrow();
    expect(log).toHaveBeenCalledWith('Database connection error', expect.any(String));
  });
});

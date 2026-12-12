import { AppConfig } from '../../src/config/app.config';
import { parseEnv } from '../../src/config/env.schema';
import { TEST_AUTH_ENV } from './test-env';

/** An AppConfig for unit tests, built from the real schema. */
export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return new AppConfig(
    parseEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      WEB_ORIGIN: 'http://localhost:3000',
      SWAGGER_ENABLED: 'false',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
      ...TEST_AUTH_ENV,
      ...overrides,
    }),
  );
}

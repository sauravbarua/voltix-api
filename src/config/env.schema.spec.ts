import { readFileSync } from 'node:fs';
import { envSchema, parseEnv } from './env.schema';

const valid = {
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  SWAGGER_ENABLED: 'false',
  DATABASE_URL: 'postgres://user:pass@localhost:5432/voltix',
};

const COMPOSE_ONLY = ['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB'];

describe('env schema', () => {
  it('parses and converts valid values', () => {
    expect(parseEnv(valid)).toMatchObject({ PORT: 4000, SWAGGER_ENABLED: false });
  });

  it('lists every missing variable at once', () => {
    for (const name of Object.keys(valid)) {
      expect(() => parseEnv({})).toThrow(name);
    }
  });

  it('rejects a WEB_ORIGIN with a path', () => {
    expect(() => parseEnv({ ...valid, WEB_ORIGIN: 'http://localhost:3000/' })).toThrow(
      'WEB_ORIGIN',
    );
  });

  it('matches .env.example', () => {
    const names = readFileSync('.env.example', 'utf8')
      .split(/\r?\n/)
      .filter((line) => /^[A-Z]/.test(line))
      .map((line) => line.split('=')[0]);
    const apiNames = names.filter((name) => !COMPOSE_ONLY.includes(name));

    expect(apiNames.sort()).toEqual(Object.keys(envSchema.shape).sort());
  });
});

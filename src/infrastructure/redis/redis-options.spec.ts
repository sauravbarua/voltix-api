import { redisOptionsFromUrl } from './redis-options';

describe('redisOptionsFromUrl', () => {
  it('reads host, port and database', () => {
    expect(redisOptionsFromUrl('redis://localhost:6380/2')).toEqual({
      host: 'localhost',
      port: 6380,
      db: 2,
    });
  });

  it('defaults the port and the database', () => {
    expect(redisOptionsFromUrl('redis://cache')).toEqual({ host: 'cache', port: 6379, db: 0 });
  });

  it('decodes credentials and turns on TLS for rediss://', () => {
    expect(redisOptionsFromUrl('rediss://app:p%40ss@cache.example.test:6379')).toEqual({
      host: 'cache.example.test',
      port: 6379,
      db: 0,
      username: 'app',
      password: 'p@ss',
      tls: {},
    });
  });

  it('strips the brackets of an IPv6 host', () => {
    expect(redisOptionsFromUrl('redis://[::1]:6379').host).toBe('::1');
  });
});

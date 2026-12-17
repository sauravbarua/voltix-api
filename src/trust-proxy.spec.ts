import { Controller, Get, Req } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import { testConfig } from '../test/helpers/test-config';
import { API_PREFIX, configureApp } from './configure-app';

@Controller('whoami')
class WhoAmIController {
  @Get()
  whoAmI(@Req() request: Request): { ip: string | undefined } {
    return { ip: request.ip };
  }
}

describe('trust proxy', () => {
  let app: NestExpressApplication;
  let url: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [WhoAmIController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, testConfig());
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/${API_PREFIX}/whoami`;
  });

  afterAll(async () => {
    await app.close();
  });

  async function ipSeenFor(forwardedFor?: string): Promise<string | undefined> {
    const response = await fetch(
      url,
      forwardedFor ? { headers: { 'X-Forwarded-For': forwardedFor } } : undefined,
    );
    return ((await response.json()) as { ip: string | undefined }).ip;
  }

  it('uses the connection address when there is no proxy header', async () => {
    expect(['127.0.0.1', '::ffff:127.0.0.1']).toContain(await ipSeenFor());
  });

  it('uses the address the proxy reports', async () => {
    expect(await ipSeenFor('203.0.113.7')).toBe('203.0.113.7');
  });

  it('trusts one hop only: an address forged before the proxy is ignored', async () => {
    expect(await ipSeenFor('198.51.100.9, 203.0.113.7')).toBe('203.0.113.7');
  });
});

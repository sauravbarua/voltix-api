import 'reflect-metadata';
import { ServiceUnavailableException } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test } from '@nestjs/testing';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

const execute = vi.fn();
const ping = vi.fn();

async function createController(): Promise<HealthController> {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      HealthService,
      { provide: getDrizzleToken(), useValue: { execute } },
      { provide: RedisService, useValue: { ping } },
    ],
  }).compile();
  return moduleRef.get(HealthController);
}

describe('HealthController', () => {
  beforeEach(() => {
    execute.mockReset();
    ping.mockReset();
  });

  it('has the decorator metadata emitted by SWC', () => {
    expect(Reflect.getMetadata('design:paramtypes', HealthController)).toEqual([HealthService]);
  });

  it('reports ok through the injected service', async () => {
    execute.mockResolvedValueOnce({ rows: [{ ok: 1 }] });
    ping.mockResolvedValueOnce(undefined);
    const controller = await createController();

    await expect(controller.check()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up' },
    });
  });

  it('answers 503 when the database fails', async () => {
    execute.mockRejectedValueOnce(new Error('connection refused'));
    const controller = await createController();

    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(ping).not.toHaveBeenCalled();
  });

  it('answers 503 when Redis fails', async () => {
    execute.mockResolvedValueOnce({ rows: [{ ok: 1 }] });
    ping.mockRejectedValueOnce(new Error('Stream is not writeable'));
    const controller = await createController();

    await expect(controller.check()).rejects.toThrow('Redis unavailable');
  });
});

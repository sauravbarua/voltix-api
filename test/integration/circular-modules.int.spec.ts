import { Test } from '@nestjs/testing';
import { PingModule } from '../fixtures/circular/ping.module';
import { PingService } from '../fixtures/circular/ping.service';
import { PongService } from '../fixtures/circular/pong.service';

describe('circular imports between two modules', () => {
  it('resolves both sides under SWC', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [PingModule] }).compile();

    expect(moduleRef.get(PingService).partnerName()).toBe('pong');
    expect(moduleRef.get(PongService, { strict: false }).partnerName()).toBe('ping');
  });
});

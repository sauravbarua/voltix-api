import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { RedisService } from '../../infrastructure/redis/redis.service';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<{ status: 'ok'; checks: { database: 'up'; redis: 'up' } }> {
    await this.probe('Database', () => this.db.execute<{ ok: number }>(sql`select 1 as ok`));
    await this.probe('Redis', () => this.redis.ping());
    return { status: 'ok', checks: { database: 'up', redis: 'up' } };
  }

  private async probe(name: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : `${name} check failed`);
      throw new ServiceUnavailableException(`${name} unavailable`);
    }
  }
}

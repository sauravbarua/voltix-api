import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async check(): Promise<{ status: 'ok'; checks: { database: 'up' } }> {
    try {
      await this.db.execute<{ ok: number }>(sql`select 1 as ok`);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : 'Database check failed');
      throw new ServiceUnavailableException('Database unavailable');
    }
    return { status: 'ok', checks: { database: 'up' } };
  }
}

import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AppConfig } from '../../config/app.config';
import { redisOptionsFromUrl } from '../redis/redis-options';
import { QUEUE_NAMES } from './queue-names';

const ONE_HOUR_SECONDS = 60 * 60;
const SEVEN_DAYS_SECONDS = 7 * 24 * ONE_HOUR_SECONDS;

/** The four queues and the Redis connection every queue and worker shares. */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        connection: redisOptionsFromUrl(config.redisUrl),
        defaultJobOptions: {
          // 10 s, 20 s, 40 s, 80 s between the five attempts.
          attempts: 5,
          backoff: { type: 'exponential', delay: 10_000 },
          removeOnComplete: { age: ONE_HOUR_SECONDS },
          removeOnFail: { age: SEVEN_DAYS_SECONDS },
        },
      }),
    }),
    BullModule.registerQueue(...Object.values(QUEUE_NAMES).map((name) => ({ name }))),
  ],
  exports: [BullModule],
})
export class QueuesModule {}

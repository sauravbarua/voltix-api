import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfig } from '../../config/app.config';

const COMMAND_TIMEOUT_MS = 2000;
const MAX_RECONNECT_DELAY_MS = 2000;
const STARTUP_WAIT_MS = 2000;

/** The API's own Redis connection. BullMQ opens its connections separately, from the same URL. */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  /** For the OTP scripts and the Google sign-in state. Callers own their key prefixes. */
  readonly client: Redis;

  constructor(config: AppConfig) {
    this.client = new Redis(config.redisUrl, {
      // Fail at once while Redis is down instead of queueing commands, so /health answers fast.
      enableOfflineQueue: false,
      commandTimeout: COMMAND_TIMEOUT_MS,
      retryStrategy: (attempt) => Math.min(attempt * 200, MAX_RECONNECT_DELAY_MS),
    });
    let failing = false;
    // One line per outage, not one per retry.
    this.client.on('error', (error: Error) => {
      if (failing) return;
      failing = true;
      this.logger.warn(`Redis connection error: ${error.message}`);
    });
    this.client.on('ready', () => {
      if (!failing) return;
      failing = false;
      this.logger.log('Redis connection restored');
    });
  }

  /** Give the first connection a moment, so the first requests do not hit a half-open client. Redis being down does not stop the API from starting. */
  async onModuleInit(): Promise<void> {
    if (this.client.status === 'ready') return;
    await new Promise<void>((resolve) => {
      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.client.off('ready', onReady);
        resolve();
      }, STARTUP_WAIT_MS);
      this.client.once('ready', onReady);
    });
  }

  async ping(): Promise<void> {
    await this.client.ping();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status === 'ready') await this.client.quit();
    else this.client.disconnect();
  }
}

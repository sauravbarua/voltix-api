import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { EmailJob } from '../../src/infrastructure/mail/email-job';
import { QUEUE_NAMES } from '../../src/infrastructure/queues/queue-names';
import { RedisService } from '../../src/infrastructure/redis/redis.service';

/** The e2e app has no worker, so the emails it would send stay in the queue, where tests read them. */
export async function queuedEmailsTo(app: INestApplication, to: string): Promise<EmailJob[]> {
  const queue = app.get<Queue<EmailJob>>(getQueueToken(QUEUE_NAMES.email), { strict: false });
  const jobs = await queue.getJobs(['waiting']);
  return jobs
    .filter((job) => job.data.to === to)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((job) => job.data);
}

/** The code of the latest queued code email (verification or reset) to an address. */
export async function latestCodeTo(app: INestApplication, to: string): Promise<string> {
  const emails = await queuedEmailsTo(app, to);
  const latest = emails.at(-1);
  if (latest?.template !== 'EMAIL_VERIFICATION' && latest?.template !== 'PASSWORD_RESET') {
    throw new Error(`No code email queued for ${to}`);
  }
  return latest.data.code;
}

/** Skips the 60-second wait between two codes. Keys follow the `otp:cooldown:*` pattern of OtpService. */
export async function skipOtpCooldown(app: INestApplication): Promise<void> {
  const { client } = app.get(RedisService, { strict: false });
  const keys = await client.keys('otp:cooldown:*');
  if (keys.length > 0) await client.del(...keys);
}

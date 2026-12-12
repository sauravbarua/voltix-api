import { getQueueToken } from '@nestjs/bullmq';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import type { EmailJob } from '../../src/infrastructure/mail/email-job';
import { EmailQueue } from '../../src/infrastructure/mail/email.queue';
import { MailModule } from '../../src/infrastructure/mail/mail.module';
import { MAIL_TRANSPORT, type MailTransport } from '../../src/infrastructure/mail/mail.service';
import { WorkerModule } from '../../src/worker.module';
import { startTestRedis, type TestRedis } from '../helpers/test-redis';

interface MailHogMessages {
  total: number;
  items: { Raw: { To: string[] }; Content: { Body: string } }[];
}

const verification = (to: string, code: string): EmailJob => ({
  template: 'EMAIL_VERIFICATION',
  to,
  data: { firstName: 'Camille', code },
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function eventually<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await wait(200);
  }
}

describe('email queue to worker to SMTP', () => {
  let redis: TestRedis;
  let mailhog: StartedTestContainer;
  let moduleRef: TestingModule | undefined;

  const messagesTo = async (address: string) => {
    const url = `http://${mailhog.getHost()}:${mailhog.getMappedPort(8025)}/api/v2/messages`;
    const body = (await (await fetch(url)).json()) as MailHogMessages;
    return body.items.filter((item) => item.Raw.To.some((to) => to.includes(address)));
  };

  beforeAll(async () => {
    [redis, mailhog] = await Promise.all([
      startTestRedis(),
      new GenericContainer('mailhog/mailhog:v1.0.1')
        .withExposedPorts(1025, 8025)
        .withWaitStrategy(Wait.forListeningPorts())
        .start(),
    ]);
    Object.assign(process.env, {
      NODE_ENV: 'test',
      PORT: '4000',
      WEB_ORIGIN: 'http://localhost:3000',
      SWAGGER_ENABLED: 'false',
      DATABASE_URL: 'postgres://voltix:voltix@127.0.0.1:1/voltix',
      REDIS_URL: redis.url,
      SMTP_HOST: mailhog.getHost(),
      SMTP_PORT: String(mailhog.getMappedPort(1025)),
    });
  });

  afterEach(async () => {
    await moduleRef?.close();
    moduleRef = undefined;
  });

  afterAll(async () => {
    await Promise.all([redis?.stop(), mailhog?.stop()]);
  });

  it('delivers an enqueued email through the worker, and ignores a repeated dedupe key', async () => {
    moduleRef = await Test.createTestingModule({ imports: [WorkerModule, MailModule] }).compile();
    await moduleRef.init();
    const queue = moduleRef.get(EmailQueue);
    const to = 'delivery@example.test';

    await queue.enqueue(verification(to, '482913'), 'verification-delivery-1');
    await queue.enqueue(verification(to, '482913'), 'verification-delivery-1');

    const messages = await eventually(
      () => messagesTo(to),
      (found) => found.length >= 1,
    );
    await wait(1500); // a duplicate, if there were one, would have arrived by now
    const all = await messagesTo(to);

    expect(messages).toHaveLength(1);
    expect(all).toHaveLength(1);
    expect(all[0].Content.Body).toContain('482913');
  });

  it('retries a job whose first sending fails', async () => {
    const sendMail = vi
      .fn<MailTransport['sendMail']>()
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
      .mockResolvedValue({});
    moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(MAIL_TRANSPORT)
      .useValue({ sendMail, close: vi.fn() })
      .compile();
    await moduleRef.init();
    const queue = moduleRef.get<Queue<EmailJob>>(getQueueToken('email'));

    const job = verification('retry@example.test', '111111');
    await queue.add(job.template, job, { attempts: 3, backoff: { type: 'fixed', delay: 100 } });

    await eventually(
      () => Promise.resolve(sendMail.mock.calls.length),
      (calls) => calls >= 2,
    );
    expect(sendMail).toHaveBeenCalledTimes(2);
  });
});

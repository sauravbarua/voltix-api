import pino from 'pino';
import { buildLoggerOptions } from './logger-options';

describe('logger options', () => {
  it('redacts cookies, authorization, signatures and passwords', () => {
    const lines: string[] = [];
    const logger = pino(buildLoggerOptions('production'), {
      write: (line: string) => lines.push(line),
    });

    logger.info({
      req: {
        headers: {
          cookie: 'secret-cookie',
          authorization: 'secret-bearer',
          'stripe-signature': 'secret-signature',
        },
      },
      body: { password: 'secret-password' },
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('secret-');
  });
});

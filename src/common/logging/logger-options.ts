import type { LoggerOptions } from 'pino';
import type { Env } from '../../config/env.schema';
import { redactRequestUrl } from './redact-url';

export function buildLoggerOptions(nodeEnv: Env['NODE_ENV']): LoggerOptions {
  return {
    level: nodeEnv === 'test' ? 'silent' : 'info',
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["stripe-signature"]',
        'res.headers["set-cookie"]',
        '*.password',
        '*.otp',
      ],
      censor: '[REDACTED]',
    },
    // pino-http hands this the standard serialized request, so only the URL and query need changing.
    serializers: { req: redactRequestUrl },
    transport:
      nodeEnv === 'development'
        ? { target: 'pino-pretty', options: { singleLine: true } }
        : undefined,
  };
}

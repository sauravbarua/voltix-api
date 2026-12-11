import type { LoggerOptions } from 'pino';
import type { Env } from '../../config/env.schema';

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
    transport:
      nodeEnv === 'development'
        ? { target: 'pino-pretty', options: { singleLine: true } }
        : undefined,
  };
}

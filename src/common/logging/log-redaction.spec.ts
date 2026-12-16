import { createServer, type Server } from 'node:http';
import { Writable } from 'node:stream';
import pinoHttp from 'pino-http';
import request from 'supertest';
import { buildLoggerOptions } from './logger-options';

/** Runs the real production logger options on a tiny app and returns every line it wrote. */
async function logsOf(send: (server: Server) => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  const log = pinoHttp(buildLoggerOptions('production'), stream);
  const server = createServer((req, res) => {
    log(req, res);
    res.setHeader('Set-Cookie', 'refresh_token=SECRET-SET-COOKIE; HttpOnly');
    res.end('{"ok":true}');
  });
  await send(server);
  await vi.waitFor(() => expect(lines.length).toBeGreaterThan(0));
  return lines.join('');
}

describe('what the request log contains', () => {
  it('has no cookie, authorization header, Stripe signature or Set-Cookie value', async () => {
    const log = await logsOf((server) =>
      request(server)
        .get('/api/v1/auth/google/callback')
        .set('Cookie', 'access_token=SECRET-COOKIE')
        .set('Authorization', 'Bearer SECRET-BEARER')
        .set('Stripe-Signature', 't=1,v1=SECRET-SIGNATURE'),
    );

    for (const secret of [
      'SECRET-COOKIE',
      'SECRET-BEARER',
      'SECRET-SIGNATURE',
      'SECRET-SET-COOKIE',
    ]) {
      expect(log).not.toContain(secret);
    }
    expect(log).toContain('[REDACTED]');
  });

  it('has no OAuth code or state from the callback URL, but keeps the route', async () => {
    const log = await logsOf((server) =>
      request(server).get(
        '/api/v1/auth/google/callback?code=SECRET-CODE&state=SECRET-STATE&scope=email',
      ),
    );

    expect(log).not.toContain('SECRET-CODE');
    expect(log).not.toContain('SECRET-STATE');
    expect(log).toContain('/api/v1/auth/google/callback');
    expect(log).toContain('scope=email');
  });

  it('has no request body: no password, OTP or Stripe payload', async () => {
    const log = await logsOf((server) =>
      request(server)
        .post('/api/v1/auth/google/callback')
        .send({ password: 'SECRET-PASSWORD', otp: 'SECRET-OTP', object: 'SECRET-STRIPE-PAYLOAD' }),
    );

    for (const secret of ['SECRET-PASSWORD', 'SECRET-OTP', 'SECRET-STRIPE-PAYLOAD']) {
      expect(log).not.toContain(secret);
    }
  });
});

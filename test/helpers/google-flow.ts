import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { GoogleProfile } from '../../src/modules/auth/google/google-identity';
import { unique } from '../factories/unique';
import { cookieNamed } from './cookies';
import type { FakeGoogleIdentity } from './fake-google';

const ORIGIN = 'http://localhost:3000';

/** `POST /auth/google/start` as the web app calls it, with what the next steps need from the answer. */
export async function startGoogleFlow(app: NestExpressApplication, acceptsTerms?: boolean) {
  const response = await request(app.getHttpServer())
    .post('/api/v1/auth/google/start')
    .set('Origin', ORIGIN)
    .send({ acceptsTerms })
    .expect(200);
  const url = new URL((response.body as { url: string }).url);
  return {
    response,
    state: url.searchParams.get('state') ?? '',
    challenge: url.searchParams.get('code_challenge') ?? '',
    stateCookie: cookieNamed(response.headers['set-cookie'], 'oauth_state').value,
  };
}

export function callbackGoogle(
  app: NestExpressApplication,
  body: { code: string; state: string },
  stateCookie?: string,
) {
  const call = request(app.getHttpServer())
    .post('/api/v1/auth/google/callback')
    .set('Origin', ORIGIN);
  return (stateCookie === undefined ? call : call.set('Cookie', `oauth_state=${stateCookie}`)).send(
    body,
  );
}

/** The whole flow for one person: start, consent at Google, callback. Returns the callback response, after checking its status. */
export async function signInWithGoogle(
  app: NestExpressApplication,
  google: FakeGoogleIdentity,
  profile: GoogleProfile,
  status: number,
  acceptsTerms?: boolean,
) {
  const flow = await startGoogleFlow(app, acceptsTerms);
  const code = unique('google-code');
  google.approve(code, flow.challenge, profile);
  return callbackGoogle(app, { code, state: flow.state }, flow.stateCookie).expect(status);
}

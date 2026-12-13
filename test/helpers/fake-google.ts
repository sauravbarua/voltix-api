import { createHash } from 'node:crypto';
import { AppError } from '../../src/common/errors/app-error';
import { GoogleIdentity, type GoogleProfile } from '../../src/modules/auth/google/google-identity';
import { unique } from '../factories/unique';

/**
 * Stands in for Google. It checks PKCE like Google does: the verifier sent at the exchange must
 * hash to the challenge sent in the authorization URL, so a wrong verifier fails the test.
 */
export class FakeGoogleIdentity extends GoogleIdentity {
  private readonly flows = new Map<string, { challenge: string; profile: GoogleProfile }>();

  authorizationUrl(state: string, codeChallenge: string): string {
    const url = new URL('https://accounts.google.test/o/oauth2/v2/auth');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  /** The person at the consent page: Google will hand `code` back for this challenge. */
  approve(code: string, challenge: string, profile: GoogleProfile): void {
    this.flows.set(code, { challenge, profile });
  }

  exchange(code: string, codeVerifier: string): Promise<GoogleProfile> {
    const flow = this.flows.get(code);
    const verifierMatches =
      flow?.challenge === createHash('sha256').update(codeVerifier).digest('base64url');
    if (!flow || !verifierMatches) {
      return Promise.reject(new AppError('UNAUTHORIZED', 401, 'Google sign-in failed'));
    }
    this.flows.delete(code); // a code works once
    return Promise.resolve(flow.profile);
  }
}

export function googleProfile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    subject: unique('google-sub'),
    email: `${unique('google')}@example.test`,
    emailVerified: true,
    givenName: 'Camille',
    familyName: 'Martin',
    ...overrides,
  };
}

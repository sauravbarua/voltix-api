import { Injectable, Logger } from '@nestjs/common';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { AppError } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app.config';
import { GoogleIdentity, type GoogleProfile } from './google-identity';

/**
 * What went wrong, safe to log. The library appends the token or its payload after a colon
 * ("Invalid token signature: eyJ...", "Token used too late, ...: {email...}"), so only the part
 * before the first colon is kept. It still tells a wrong client secret from a replayed code.
 */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message.split(':')[0] : 'unknown error';
}

@Injectable()
export class OAuth2GoogleIdentity extends GoogleIdentity {
  private readonly logger = new Logger(OAuth2GoogleIdentity.name);
  private readonly client: OAuth2Client;

  constructor(private readonly config: AppConfig) {
    super();
    this.client = new OAuth2Client({
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      redirectUri: config.googleRedirectUri,
    });
  }

  authorizationUrl(state: string, codeChallenge: string): string {
    return this.client.generateAuthUrl({
      scope: ['openid', 'email', 'profile'],
      state,
      code_challenge: codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      prompt: 'select_account',
    });
  }

  async exchange(code: string, codeVerifier: string): Promise<GoogleProfile> {
    try {
      const { tokens } = await this.client.getToken({ code, codeVerifier });
      if (!tokens.id_token) throw new Error('Google returned no ID token');
      // Checks the signature, the expiry and that the token was issued for this client.
      const ticket = await this.client.verifyIdToken({
        idToken: tokens.id_token,
        audience: this.config.googleClientId,
      });
      const payload = ticket.getPayload();
      if (!payload?.email) throw new Error('The ID token has no email');
      return {
        subject: payload.sub,
        email: payload.email.toLowerCase(),
        emailVerified: payload.email_verified === true,
        givenName: payload.given_name ?? null,
        familyName: payload.family_name ?? null,
      };
    } catch (error) {
      this.logger.warn(`Google sign-in failed: ${reasonOf(error)}`);
      throw new AppError('UNAUTHORIZED', 401, 'Google sign-in failed');
    }
  }
}

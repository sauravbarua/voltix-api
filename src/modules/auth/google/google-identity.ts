export interface GoogleProfile {
  /** Google's stable account id (the `sub` claim). */
  subject: string;
  email: string;
  emailVerified: boolean;
  givenName: string | null;
  familyName: string | null;
}

/** What the API needs from Google. Tests replace it, so no test ever calls Google. */
export abstract class GoogleIdentity {
  /** The consent-page URL for a sign-in with this state and PKCE challenge. */
  abstract authorizationUrl(state: string, codeChallenge: string): string;

  /** Swaps the code for tokens, verifies the ID token and returns who signed in. Throws 401 on any failure. */
  abstract exchange(code: string, codeVerifier: string): Promise<GoogleProfile>;
}

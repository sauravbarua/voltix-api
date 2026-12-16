/** Query parameters that carry a secret: the OAuth code and state, and the tokens and codes of the email links. */
const SECRET_PARAMETERS = new Set([
  'code',
  'state',
  'token',
  'otp',
  'id_token',
  'access_token',
  'refresh_token',
]);

const REDACTED = '[REDACTED]';

function nameOf(pair: string): string {
  const name = pair.split('=')[0];
  try {
    return decodeURIComponent(name).toLowerCase();
  } catch {
    return name.toLowerCase();
  }
}

/** The URL with the value of every secret query parameter replaced; the rest is kept for debugging. */
export function redactUrl(url: string): string {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return url;
  const query = url
    .slice(queryStart + 1)
    .split('&')
    .map((pair) =>
      pair.includes('=') && SECRET_PARAMETERS.has(nameOf(pair))
        ? `${pair.split('=')[0]}=${REDACTED}`
        : pair,
    )
    .join('&');
  return `${url.slice(0, queryStart + 1)}${query}`;
}

function redactQuery(query: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(query).map(([name, value]) => [
      name,
      SECRET_PARAMETERS.has(name.toLowerCase()) ? REDACTED : value,
    ]),
  );
}

/**
 * A pino-http `req` serializer: the standard output, with the secrets removed from the URL and from
 * the parsed `query`, which Express adds and the standard serializer copies.
 */
export function redactRequestUrl<T extends Record<string, unknown>>(req: T): T {
  const { url, query } = req;
  return {
    ...req,
    ...(typeof url === 'string' && { url: redactUrl(url) }),
    ...(typeof query === 'object' && query !== null && { query: redactQuery(query) }),
  };
}

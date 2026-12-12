/** Reads the `name=value` pairs and attributes of one Set-Cookie header, as a browser would. */
export interface ParsedCookie {
  name: string;
  value: string;
  attributes: Record<string, string | true>;
}

export function parseSetCookies(header: string | string[] | undefined): ParsedCookie[] {
  const lines = header === undefined ? [] : Array.isArray(header) ? header : [header];
  return lines.map((line) => {
    const [pair, ...rest] = line.split(';').map((part) => part.trim());
    const separator = pair.indexOf('=');
    const attributes: Record<string, string | true> = {};
    for (const part of rest) {
      const at = part.indexOf('=');
      if (at === -1) attributes[part.toLowerCase()] = true;
      else attributes[part.slice(0, at).toLowerCase()] = part.slice(at + 1);
    }
    return { name: pair.slice(0, separator), value: pair.slice(separator + 1), attributes };
  });
}

export function cookieNamed(header: string | string[] | undefined, name: string): ParsedCookie {
  const found = parseSetCookies(header).find((cookie) => cookie.name === name);
  if (!found) throw new Error(`No ${name} cookie in: ${JSON.stringify(header)}`);
  return found;
}

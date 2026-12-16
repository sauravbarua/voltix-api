import { redactRequestUrl, redactUrl } from './redact-url';

describe('redactUrl', () => {
  it('hides the OAuth code and state and keeps the other parameters', () => {
    expect(redactUrl('/api/v1/auth/google/callback?code=4%2F0AbC&state=xyz&scope=email')).toBe(
      '/api/v1/auth/google/callback?code=[REDACTED]&state=[REDACTED]&scope=email',
    );
  });

  it('matches the parameter name whatever its case or encoding', () => {
    expect(redactUrl('/x?CODE=a&%74oken=b&otp=c')).toBe(
      '/x?CODE=[REDACTED]&%74oken=[REDACTED]&otp=[REDACTED]',
    );
  });

  it('leaves a URL without a query, or without a secret, as it is', () => {
    expect(redactUrl('/api/v1/products')).toBe('/api/v1/products');
    expect(redactUrl('/api/v1/products?page=2&sort=price')).toBe(
      '/api/v1/products?page=2&sort=price',
    );
  });

  it('does not touch a parameter that merely starts with a secret name', () => {
    expect(redactUrl('/x?codec=a&states=b')).toBe('/x?codec=a&states=b');
  });

  it('survives a malformed percent sequence', () => {
    expect(redactUrl('/x?%E0%A4%A=1&code=2')).toBe('/x?%E0%A4%A=1&code=[REDACTED]');
  });
});

describe('redactRequestUrl', () => {
  it('hides the secrets of the parsed query too', () => {
    expect(redactRequestUrl({ query: { code: 'a', State: 'b', page: '2' } })).toEqual({
      query: { code: '[REDACTED]', State: '[REDACTED]', page: '2' },
    });
  });

  it('keeps the other fields of the serialized request', () => {
    expect(redactRequestUrl({ id: 1, method: 'GET', url: '/cb?code=secret' })).toEqual({
      id: 1,
      method: 'GET',
      url: '/cb?code=[REDACTED]',
    });
  });

  it('returns a request without a url as it is', () => {
    expect(redactRequestUrl({ id: 1 })).toEqual({ id: 1 });
  });
});

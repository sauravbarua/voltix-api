import { buildOpenApiDocument } from '../../src/configure-app';
import { startTestApp, type TestApp } from '../helpers/test-app';

/** Every `$ref` of the document, wherever it sits. */
function refsOf(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((item) => refsOf(item, found));
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') found.push(value);
      else refsOf(value, found);
    }
  }
  return found;
}

describe('the OpenAPI document', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await startTestApp();
  });
  afterAll(async () => {
    await testApp?.stop();
  });

  it('lists the routes under the API prefix, with the admin dashboard and the Stripe webhook', () => {
    const document = buildOpenApiDocument(testApp.app);

    expect(document.openapi).toMatch(/^3\./);
    expect(document.info.title).toBe('Voltix API');
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/admin/stats',
        '/api/v1/webhooks/stripe',
        '/api/v1/products',
      ]),
    );
  });

  it('has no $ref that points at a missing component', () => {
    const document = buildOpenApiDocument(testApp.app);
    const schemas = new Set(Object.keys(document.components?.schemas ?? {}));

    const missing = refsOf(document).filter(
      (ref) => !schemas.has(ref.replace('#/components/schemas/', '')),
    );

    expect(missing).toEqual([]);
  });

  it('is plain JSON, so openapi:export can write it', () => {
    const document = buildOpenApiDocument(testApp.app);

    expect(JSON.parse(JSON.stringify(document))).toEqual(document);
  });
});

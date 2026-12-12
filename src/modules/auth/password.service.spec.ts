import { testConfig } from '../../../test/helpers/test-config';
import { PasswordService } from './password.service';

const service = new PasswordService(testConfig());

describe('PasswordService', () => {
  it('hashes with bcrypt and verifies', async () => {
    const hashed = await service.hash('correct horse');
    expect(hashed).toMatch(/^\$2[aby]\$04\$/);
    expect(await service.verify('correct horse', hashed)).toBe(true);
    expect(await service.verify('wrong horse', hashed)).toBe(false);
  });

  it('refuses a password under 8 characters', async () => {
    await expect(service.hash('short')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    });
  });

  it('refuses more than 72 bytes instead of truncating, counting bytes not characters', async () => {
    await expect(service.hash('a'.repeat(73))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(service.hash('é'.repeat(37))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' }); // 74 bytes
    await expect(service.hash('a'.repeat(72))).resolves.toBeTypeOf('string');
    await expect(service.hash('é'.repeat(36))).resolves.toBeTypeOf('string'); // 72 bytes
  });

  it('the unknown-account check always answers false', async () => {
    await expect(service.verifyUnknownAccount('anything')).resolves.toBe(false);
  });
});

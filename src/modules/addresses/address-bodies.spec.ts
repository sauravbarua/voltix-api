import { addressParamsSchema } from './address.params';
import { createAddressBodySchema } from './create-address.body';
import { updateAddressBodySchema } from './update-address.body';

const create = {
  firstName: ' Camille ',
  lastName: 'Martin',
  line1: ' 12 rue de la Paix ',
  postalCode: '75002',
  city: 'Paris',
  phone: '06 12 34 56 78',
};

describe('create address body', () => {
  it('trims the text, stores the phone in international form and turns empty optional text into null', () => {
    expect(createAddressBodySchema.parse({ ...create, label: '  ', line2: '' })).toEqual({
      label: null,
      firstName: 'Camille',
      lastName: 'Martin',
      line1: '12 rue de la Paix',
      line2: null,
      postalCode: '75002',
      city: 'Paris',
      phone: '+33612345678',
    });
  });

  it('keeps the optional fields it was given, and drops what it does not own', () => {
    const parsed = createAddressBodySchema.parse({
      ...create,
      label: 'Maison',
      line2: 'Bâtiment B',
      country: 'FR',
      isDefault: true,
      userId: 'someone-else',
      id: 'x',
    });

    expect(parsed).toMatchObject({
      label: 'Maison',
      line2: 'Bâtiment B',
      country: 'FR',
      isDefault: true,
    });
    expect(parsed).not.toHaveProperty('userId');
    expect(parsed).not.toHaveProperty('id');
  });

  it.each([
    ['a missing first name', { firstName: undefined }],
    ['a blank city', { city: '   ' }],
    ['a missing line 1', { line1: undefined }],
    ['an overseas postal code', { postalCode: '97100' }],
    ['a postal code with a space', { postalCode: '75 002' }],
    ['a phone that is not French', { phone: '+44 7911 123456' }],
    ['a missing phone', { phone: undefined }],
    ['another country', { country: 'BE' }],
    ['a label of 51 characters', { label: 'x'.repeat(51) }],
    ['a line 1 of 101 characters', { line1: 'x'.repeat(101) }],
    ['a default flag that is not a boolean', { isDefault: 'yes' }],
  ])('rejects %s', (_label, overrides) => {
    expect(createAddressBodySchema.safeParse({ ...create, ...overrides }).success).toBe(false);
  });
});

describe('update address body', () => {
  it('needs at least one field', () => {
    expect(updateAddressBodySchema.safeParse({}).success).toBe(false);
    expect(updateAddressBodySchema.safeParse({ userId: 'x' }).success).toBe(false);
  });

  it('accepts one field, and null to clear the label or the second line', () => {
    expect(updateAddressBodySchema.parse({ city: ' Lyon ' })).toEqual({ city: 'Lyon' });
    expect(updateAddressBodySchema.parse({ label: null, line2: '' })).toEqual({
      label: null,
      line2: null,
    });
  });

  it('only turns the default on: false is refused', () => {
    expect(updateAddressBodySchema.parse({ isDefault: true })).toEqual({ isDefault: true });
    expect(updateAddressBodySchema.safeParse({ isDefault: false }).success).toBe(false);
  });

  it('applies the same rules to the fields as creation does', () => {
    expect(updateAddressBodySchema.parse({ phone: '01.23.45.67.89' })).toEqual({
      phone: '+33123456789',
    });
    expect(updateAddressBodySchema.safeParse({ postalCode: '96000' }).success).toBe(false);
    expect(updateAddressBodySchema.safeParse({ phone: '12345' }).success).toBe(false);
    expect(updateAddressBodySchema.safeParse({ firstName: '  ' }).success).toBe(false);
  });
});

describe('address params', () => {
  it('needs a uuid', () => {
    expect(addressParamsSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
    const id = 'b6d4e8a2-1c3f-4d5a-9e7b-2f1a3c5d7e90';
    expect(addressParamsSchema.parse({ id })).toEqual({ id });
  });
});

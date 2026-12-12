import { links } from './links';

describe('links', () => {
  it('builds the order link under /account/orders', () => {
    expect(links.order('https://voltix.example.test', 'abc')).toBe(
      'https://voltix.example.test/account/orders/abc',
    );
  });
});

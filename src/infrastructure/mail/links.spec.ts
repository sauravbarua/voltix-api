import { links } from './links';

describe('links', () => {
  it('builds the order link under /account/orders', () => {
    expect(links.order('https://voltix.example.test', 'abc')).toBe(
      'https://voltix.example.test/account/orders/abc',
    );
  });

  it('builds the cart link and the page Stripe sends the customer back to', () => {
    const origin = 'https://voltix.example.test';
    expect(links.cart(origin)).toBe('https://voltix.example.test/cart');
    expect(links.checkoutSuccess(origin, 'abc')).toBe(
      'https://voltix.example.test/account/orders/abc?checkout=success',
    );
  });
});

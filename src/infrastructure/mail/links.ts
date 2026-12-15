/** Every web link used in an email lives here, so a path change in the web app costs one edit. */
export const links = {
  home: (webOrigin: string): string => webOrigin,
  order: (webOrigin: string, orderId: string): string => `${webOrigin}/account/orders/${orderId}`,
  cart: (webOrigin: string): string => `${webOrigin}/cart`,
  /** Where Stripe sends the customer after paying. The page must poll the order: this redirect proves nothing. */
  checkoutSuccess: (webOrigin: string, orderId: string): string =>
    `${webOrigin}/account/orders/${orderId}?checkout=success`,
};

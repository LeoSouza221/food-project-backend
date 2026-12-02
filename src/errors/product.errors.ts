export class ProductInCartError extends Error {
  constructor(options?: ErrorOptions) {
    super('Product is in one or more carts.', options);
    this.name = 'ProductInCartError';
  }
}

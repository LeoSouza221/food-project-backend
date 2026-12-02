export class InvalidCartItemDataError extends Error {
  constructor() {
    super('Invalid cart item data');
    this.name = 'InvalidCartItemDataError';
  }
}

export class CartItemNotFoundError extends Error {
  constructor(options?: ErrorOptions) {
    super('Cart item not found.', options);
    this.name = 'CartItemNotFoundError';
  }
}

export class CartProductNotFoundError extends Error {
  constructor(options?: ErrorOptions) {
    super('Product not found.', options);
    this.name = 'CartProductNotFoundError';
  }
}

export class CartItemQuantityLimitError extends Error {
  constructor(options?: ErrorOptions) {
    super('Cart item quantity limit exceeded.', options);
    this.name = 'CartItemQuantityLimitError';
  }
}

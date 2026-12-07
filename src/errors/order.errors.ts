export class OrderNotFoundError extends Error {
  constructor(options?: ErrorOptions) {
    super('Order not found.', options);
    this.name = 'OrderNotFoundError';
  }
}

export class EmptyOrderCartError extends Error {
  constructor() {
    super('Cannot create an order from an empty cart.');
    this.name = 'EmptyOrderCartError';
  }
}

export class OrderUserNotFoundError extends Error {
  constructor(options?: ErrorOptions) {
    super('User not found.', options);
    this.name = 'OrderUserNotFoundError';
  }
}

export class InvalidOrderDataError extends Error {
  constructor() {
    super('Invalid order data.');
    this.name = 'InvalidOrderDataError';
  }
}

export class InvalidOrderStatusError extends Error {
  constructor() {
    super('Invalid order status.');
    this.name = 'InvalidOrderStatusError';
  }
}

export class InvalidOrderStatusTransitionError extends Error {
  constructor() {
    super('Order status transition is not allowed.');
    this.name = 'InvalidOrderStatusTransitionError';
  }
}

export class OrderStatusConflictError extends Error {
  constructor() {
    super('Order status changed before the update could be applied.');
    this.name = 'OrderStatusConflictError';
  }
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidCartItemDataError } from '../errors/cart.errors.js';
import * as repository from '../repositories/cart.repository.js';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
  validateAddCartItem,
  validateUpdateCartItem,
} from './cart.service.js';

vi.mock('../repositories/cart.repository.js', () => ({
  getCartItemsRepository: vi.fn(),
  addCartItemRepository: vi.fn(),
  updateCartItemQuantityRepository: vi.fn(),
  removeCartItemRepository: vi.fn(),
  clearCartRepository: vi.fn(),
}));

const productId = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repository.getCartItemsRepository).mockResolvedValue([
    { product_id: productId, name: 'Burger', price: '10.10', quantity: 3 },
    { product_id: 'other', name: 'Soda', price: '5.55', quantity: 1 },
  ]);
});

describe('validateAddCartItem', () => {
  it('accepts a valid payload', () => {
    expect(validateAddCartItem({ productId, quantity: 1 })).toBe(true);
    expect(validateAddCartItem({ productId, quantity: 99 })).toBe(true);
  });

  it.each([
    null,
    [],
    'x',
    {},
    { productId },
    { quantity: 1 },
    { productId: 'not-uuid', quantity: 1 },
    { productId, quantity: 0 },
    { productId, quantity: 100 },
    { productId, quantity: 1.5 },
    { productId, quantity: '1' },
    { productId, quantity: 1, extra: true },
  ])('rejects %j', (payload) => {
    expect(validateAddCartItem(payload)).toBe(false);
  });
});

describe('validateUpdateCartItem', () => {
  it('accepts a valid payload', () => {
    expect(validateUpdateCartItem({ quantity: 5 })).toBe(true);
  });

  it.each([null, {}, { quantity: 0 }, { quantity: 100 }, { quantity: 1, productId }])(
    'rejects %j',
    (payload) => {
      expect(validateUpdateCartItem(payload)).toBe(false);
    },
  );
});

describe('getCart', () => {
  it('maps rows and computes subtotals and total', async () => {
    await expect(getCart('user-1')).resolves.toEqual({
      items: [
        { productId, name: 'Burger', unitPrice: 10.1, quantity: 3, subtotal: 30.3 },
        { productId: 'other', name: 'Soda', unitPrice: 5.55, quantity: 1, subtotal: 5.55 },
      ],
      total: 35.85,
    });
  });

  it('returns an empty cart', async () => {
    vi.mocked(repository.getCartItemsRepository).mockResolvedValue([]);

    await expect(getCart('user-1')).resolves.toEqual({ items: [], total: 0 });
  });
});

describe('addCartItem', () => {
  it('adds the product and returns the cart', async () => {
    const cart = await addCartItem('user-1', { productId, quantity: 2 });

    expect(repository.addCartItemRepository).toHaveBeenCalledWith('user-1', productId, 2, 99);
    expect(cart.items).toHaveLength(2);
  });

  it('rejects invalid payloads without touching the repository', async () => {
    await expect(addCartItem('user-1', { productId })).rejects.toThrow(InvalidCartItemDataError);
    expect(repository.addCartItemRepository).not.toHaveBeenCalled();
  });
});

describe('updateCartItem', () => {
  it('updates the quantity', async () => {
    await updateCartItem('user-1', productId, { quantity: 4 });

    expect(repository.updateCartItemQuantityRepository).toHaveBeenCalledWith(
      'user-1',
      productId,
      4,
    );
  });

  it('rejects invalid payloads', async () => {
    await expect(updateCartItem('user-1', productId, { quantity: 0 })).rejects.toThrow(
      InvalidCartItemDataError,
    );
    expect(repository.updateCartItemQuantityRepository).not.toHaveBeenCalled();
  });
});

describe('removeCartItem', () => {
  it('removes the product and returns the cart', async () => {
    await removeCartItem('user-1', productId);

    expect(repository.removeCartItemRepository).toHaveBeenCalledWith('user-1', productId);
  });
});

describe('clearCart', () => {
  it('clears the cart and returns it', async () => {
    await clearCart('user-1');

    expect(repository.clearCartRepository).toHaveBeenCalledWith('user-1');
  });
});

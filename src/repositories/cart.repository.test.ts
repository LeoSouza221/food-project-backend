import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryResult } from 'pg';
import { pool } from '../database/pool.js';
import {
  CartItemNotFoundError,
  CartItemQuantityLimitError,
  CartProductNotFoundError,
} from '../errors/cart.errors.js';
import {
  addCartItemRepository,
  clearCartRepository,
  getCartItemsRepository,
  removeCartItemRepository,
  updateCartItemQuantityRepository,
} from './cart.repository.js';

vi.mock('../database/pool.js', () => ({ pool: { query: vi.fn() } }));

const mockQuery = vi.mocked(pool.query) as unknown as ReturnType<typeof vi.fn>;
const result = (rows: unknown[], rowCount = rows.length) =>
  ({ rows, rowCount }) as unknown as QueryResult;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('getCartItemsRepository', () => {
  it('returns the cart rows of the user', async () => {
    const rows = [{ product_id: 'p', name: 'X', price: '10.00', quantity: 2 }];
    mockQuery.mockResolvedValueOnce(result(rows));

    await expect(getCartItemsRepository('user-1')).resolves.toEqual(rows);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('WHERE c.user_id = $1'), [
      'user-1',
    ]);
  });
});

describe('addCartItemRepository', () => {
  it('upserts the cart and the item', async () => {
    mockQuery.mockResolvedValueOnce(result([{ id: 'cart-1' }]));
    mockQuery.mockResolvedValueOnce(result([], 1));

    await addCartItemRepository('user-1', 'prod-1', 2, 99);

    expect(mockQuery).toHaveBeenNthCalledWith(2, expect.any(String), ['cart-1', 'prod-1', 2, 99]);
  });

  it('throws CartProductNotFoundError on a foreign key violation', async () => {
    mockQuery.mockResolvedValueOnce(result([{ id: 'cart-1' }]));
    mockQuery.mockRejectedValueOnce(Object.assign(new Error('fk'), { code: '23503' }));

    await expect(addCartItemRepository('user-1', 'prod-1', 1, 99)).rejects.toThrow(
      CartProductNotFoundError,
    );
  });

  it('rethrows unexpected errors', async () => {
    mockQuery.mockResolvedValueOnce(result([{ id: 'cart-1' }]));
    mockQuery.mockRejectedValueOnce(new Error('boom'));

    await expect(addCartItemRepository('user-1', 'prod-1', 1, 99)).rejects.toThrow('boom');
  });

  it('throws CartItemQuantityLimitError when the sum exceeds the limit', async () => {
    mockQuery.mockResolvedValueOnce(result([{ id: 'cart-1' }]));
    mockQuery.mockResolvedValueOnce(result([], 0));

    await expect(addCartItemRepository('user-1', 'prod-1', 1, 99)).rejects.toThrow(
      CartItemQuantityLimitError,
    );
  });

  it('throws when the cart cannot be obtained', async () => {
    mockQuery.mockResolvedValueOnce(result([]));

    await expect(addCartItemRepository('user-1', 'prod-1', 1, 99)).rejects.toThrow();
  });
});

describe('updateCartItemQuantityRepository', () => {
  it('updates the quantity', async () => {
    mockQuery.mockResolvedValueOnce(result([], 1));

    await expect(updateCartItemQuantityRepository('u', 'p', 3)).resolves.toBeUndefined();
    expect(mockQuery).toHaveBeenCalledWith(expect.any(String), ['u', 'p', 3]);
  });

  it('throws CartItemNotFoundError when nothing was updated', async () => {
    mockQuery.mockResolvedValueOnce(result([], 0));

    await expect(updateCartItemQuantityRepository('u', 'p', 3)).rejects.toThrow(
      CartItemNotFoundError,
    );
  });
});

describe('removeCartItemRepository', () => {
  it('removes the item', async () => {
    mockQuery.mockResolvedValueOnce(result([], 1));

    await expect(removeCartItemRepository('u', 'p')).resolves.toBeUndefined();
  });

  it('touches the cart updated_at after removing the item', async () => {
    mockQuery.mockResolvedValueOnce(result([], 1));
    mockQuery.mockResolvedValueOnce(result([], 1));

    await removeCartItemRepository('u', 'p');

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('DELETE FROM cart_items'),
      ['u', 'p'],
    );
    expect(mockQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/UPDATE carts\s+SET updated_at = NOW\(\)\s+WHERE user_id = \$1/),
      ['u'],
    );
  });

  it('throws CartItemNotFoundError when nothing was removed', async () => {
    mockQuery.mockResolvedValueOnce(result([], 0));

    await expect(removeCartItemRepository('u', 'p')).rejects.toThrow(CartItemNotFoundError);
  });
});

describe('clearCartRepository', () => {
  it('clears the items of the user without failing on an empty cart', async () => {
    mockQuery.mockResolvedValueOnce(result([], 0));

    await expect(clearCartRepository('u')).resolves.toBeUndefined();
    expect(mockQuery).toHaveBeenCalledWith(expect.any(String), ['u']);
  });

  it('touches the cart updated_at after clearing the items', async () => {
    mockQuery.mockResolvedValueOnce(result([], 2));
    mockQuery.mockResolvedValueOnce(result([], 1));

    await clearCartRepository('u');

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('DELETE FROM cart_items'),
      ['u'],
    );
    expect(mockQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/UPDATE carts\s+SET updated_at = NOW\(\)\s+WHERE user_id = \$1/),
      ['u'],
    );
  });
});

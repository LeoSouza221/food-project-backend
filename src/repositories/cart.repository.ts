import { pool } from '../database/pool.js';
import {
  CartItemNotFoundError,
  CartItemQuantityLimitError,
  CartProductNotFoundError,
} from '../errors/cart.errors.js';
import type { CartItemRow } from '../types/cart.js';

const isForeignKeyViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23503';

export const getCartItemsRepository = async (userId: string): Promise<CartItemRow[]> => {
  const query = `
    SELECT ci.product_id, p.name, p.price, ci.quantity
    FROM carts c
    JOIN cart_items ci ON ci.cart_id = c.id
    JOIN products p ON p.id = ci.product_id
    WHERE c.user_id = $1
    ORDER BY ci.created_at, ci.id;
  `;
  const { rows } = await pool.query<CartItemRow>(query, [userId]);

  return rows;
};

export const addCartItemRepository = async (
  userId: string,
  productId: string,
  quantity: number,
  maxQuantity: number,
): Promise<void> => {
  const cartQuery = `
    INSERT INTO carts (user_id) VALUES ($1)
    ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
    RETURNING id;
  `;
  const { rows } = await pool.query<{ id: string }>(cartQuery, [userId]);
  const cart = rows[0];

  if (!cart) {
    throw new Error('It was not possible to get the cart.');
  }

  const itemQuery = `
    INSERT INTO cart_items (cart_id, product_id, quantity)
    VALUES ($1, $2, $3)
    ON CONFLICT (cart_id, product_id) DO UPDATE
      SET quantity = cart_items.quantity + EXCLUDED.quantity, updated_at = NOW()
      WHERE cart_items.quantity + EXCLUDED.quantity <= $4;
  `;

  let rowCount: number | null;
  try {
    ({ rowCount } = await pool.query(itemQuery, [cart.id, productId, quantity, maxQuantity]));
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new CartProductNotFoundError({ cause: error });
    }

    throw error;
  }

  if (rowCount === 0) {
    throw new CartItemQuantityLimitError();
  }
};

export const updateCartItemQuantityRepository = async (
  userId: string,
  productId: string,
  quantity: number,
): Promise<void> => {
  const query = `
    UPDATE cart_items ci
    SET quantity = $3, updated_at = NOW()
    FROM carts c
    WHERE ci.cart_id = c.id AND c.user_id = $1 AND ci.product_id = $2;
  `;
  const result = await pool.query(query, [userId, productId, quantity]);

  if (result.rowCount === 0) {
    throw new CartItemNotFoundError();
  }
};

export const removeCartItemRepository = async (
  userId: string,
  productId: string,
): Promise<void> => {
  const query = `
    DELETE FROM cart_items ci
    USING carts c
    WHERE ci.cart_id = c.id AND c.user_id = $1 AND ci.product_id = $2;
  `;
  const result = await pool.query(query, [userId, productId]);

  const queryUpdateCart = `
    UPDATE carts
    SET updated_at = NOW()
    WHERE user_id = $1;
  `;

  await pool.query(queryUpdateCart, [userId]);

  if (result.rowCount === 0) {
    throw new CartItemNotFoundError();
  }
};

export const clearCartRepository = async (userId: string): Promise<void> => {
  const query = `
    DELETE FROM cart_items ci
    USING carts c
    WHERE ci.cart_id = c.id AND c.user_id = $1;
  `;
  await pool.query(query, [userId]);

  const queryUpdateCart = `
    UPDATE carts
    SET updated_at = NOW()
    WHERE user_id = $1;
  `;
  await pool.query(queryUpdateCart, [userId]);
};

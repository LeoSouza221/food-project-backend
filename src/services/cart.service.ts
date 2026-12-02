import {
  addCartItemRepository,
  clearCartRepository,
  getCartItemsRepository,
  removeCartItemRepository,
  updateCartItemQuantityRepository,
} from '../repositories/cart.repository.js';
import { InvalidCartItemDataError } from '../errors/cart.errors.js';
import type { AddCartItemInput, Cart, UpdateCartItemInput } from '../types/cart.js';

export const MAX_CART_ITEM_QUANTITY = 99;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOnlyKeys = (value: Record<string, unknown>, allowed: string[]): boolean =>
  Object.keys(value).every((key) => allowed.includes(key));

const isValidQuantity = (quantity: unknown): quantity is number =>
  typeof quantity === 'number' &&
  Number.isInteger(quantity) &&
  quantity >= 1 &&
  quantity <= MAX_CART_ITEM_QUANTITY;

const isValidProductId = (productId: unknown): productId is string =>
  typeof productId === 'string' && uuidPattern.test(productId);

export const validateAddCartItem = (payload: unknown): payload is AddCartItemInput =>
  isPlainObject(payload) &&
  hasOnlyKeys(payload, ['productId', 'quantity']) &&
  isValidProductId(payload.productId) &&
  isValidQuantity(payload.quantity);

export const validateUpdateCartItem = (payload: unknown): payload is UpdateCartItemInput =>
  isPlainObject(payload) && hasOnlyKeys(payload, ['quantity']) && isValidQuantity(payload.quantity);

export const getCart = async (userId: string): Promise<Cart> => {
  const rows = await getCartItemsRepository(userId);
  const items = rows.map((row) => {
    const unitPrice = Number(row.price);

    return {
      productId: row.product_id,
      name: row.name,
      unitPrice,
      quantity: row.quantity,
      subtotal: Math.round(unitPrice * row.quantity * 100) / 100,
    };
  });
  const totalCents = items.reduce((sum, item) => sum + Math.round(item.subtotal * 100), 0);

  return { items, total: totalCents / 100 };
};

export const addCartItem = async (userId: string, payload: unknown): Promise<Cart> => {
  if (!validateAddCartItem(payload)) {
    throw new InvalidCartItemDataError();
  }

  await addCartItemRepository(userId, payload.productId, payload.quantity, MAX_CART_ITEM_QUANTITY);

  return getCart(userId);
};

export const updateCartItem = async (
  userId: string,
  productId: string,
  payload: unknown,
): Promise<Cart> => {
  if (!validateUpdateCartItem(payload)) {
    throw new InvalidCartItemDataError();
  }

  await updateCartItemQuantityRepository(userId, productId, payload.quantity);

  return getCart(userId);
};

export const removeCartItem = async (userId: string, productId: string): Promise<Cart> => {
  await removeCartItemRepository(userId, productId);

  return getCart(userId);
};

export const clearCart = async (userId: string): Promise<Cart> => {
  await clearCartRepository(userId);

  return getCart(userId);
};

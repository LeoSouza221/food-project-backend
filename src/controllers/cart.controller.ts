import type { ServerResponse } from 'node:http';
import {
  CartItemNotFoundError,
  CartItemQuantityLimitError,
  CartProductNotFoundError,
  InvalidCartItemDataError,
} from '../errors/cart.errors.js';
import { InvalidJsonBodyError, readJsonBody, sendJson } from '../http/json.js';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
} from '../services/cart.service.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const mapError = (res: ServerResponse, error: unknown) => {
  if (error instanceof InvalidCartItemDataError) {
    return sendJson(res, 400, { error: 'Invalid cart item data' });
  }

  if (error instanceof CartItemNotFoundError) {
    return sendJson(res, 404, { error: 'Cart item not found' });
  }

  if (error instanceof CartProductNotFoundError) {
    return sendJson(res, 404, { error: 'Product not found' });
  }

  if (error instanceof CartItemQuantityLimitError) {
    return sendJson(res, 409, { error: 'Cart item quantity limit exceeded' });
  }

  return sendJson(res, 500, { error: 'Internal Server Error' });
};

const readBody = async (req: AuthenticatedRequest, res: ServerResponse) => {
  try {
    return { body: await readJsonBody(req) };
  } catch (error) {
    if (error instanceof InvalidJsonBodyError) {
      sendJson(res, 400, { error: 'Invalid JSON' });
    } else {
      sendJson(res, 500, { error: 'Internal Server Error' });
    }

    return null;
  }
};

export const getCartController = async (req: AuthenticatedRequest, res: ServerResponse) => {
  try {
    const cart = await getCart(req.auth.userId);
    return sendJson(res, 200, { cart });
  } catch (error) {
    return mapError(res, error);
  }
};

export const addCartItemController = async (req: AuthenticatedRequest, res: ServerResponse) => {
  const parsed = await readBody(req, res);
  if (!parsed) return;

  try {
    const cart = await addCartItem(req.auth.userId, parsed.body);
    return sendJson(res, 201, { message: 'Product added to cart', cart });
  } catch (error) {
    return mapError(res, error);
  }
};

export const updateCartItemController = async (
  req: AuthenticatedRequest,
  res: ServerResponse,
  productId: string,
) => {
  if (!uuidPattern.test(productId)) {
    return sendJson(res, 400, { error: 'Invalid product ID' });
  }

  const parsed = await readBody(req, res);
  if (!parsed) return;

  try {
    const cart = await updateCartItem(req.auth.userId, productId, parsed.body);
    return sendJson(res, 200, { message: 'Cart item updated', cart });
  } catch (error) {
    return mapError(res, error);
  }
};

export const removeCartItemController = async (
  req: AuthenticatedRequest,
  res: ServerResponse,
  productId: string,
) => {
  if (!uuidPattern.test(productId)) {
    return sendJson(res, 400, { error: 'Invalid product ID' });
  }

  try {
    const cart = await removeCartItem(req.auth.userId, productId);
    return sendJson(res, 200, { message: 'Product removed from cart', cart });
  } catch (error) {
    return mapError(res, error);
  }
};

export const clearCartController = async (req: AuthenticatedRequest, res: ServerResponse) => {
  try {
    const cart = await clearCart(req.auth.userId);
    return sendJson(res, 200, { message: 'Cart cleared', cart });
  } catch (error) {
    return mapError(res, error);
  }
};

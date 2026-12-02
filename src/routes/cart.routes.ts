import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  addCartItemController,
  clearCartController,
  getCartController,
  removeCartItemController,
  updateCartItemController,
} from '../controllers/cart.controller.js';
import { sendJson } from '../http/json.js';
import { requireAuth } from '../middlewares/require-auth.js';

const roles = ['customer', 'admin'] as ('customer' | 'admin')[];

const methodNotAllowed = (res: ServerResponse, allow: string) =>
  sendJson(res, 405, { error: 'Method Not Allowed' }, { Allow: allow });

export const cartRoutes = async (req: IncomingMessage, res: ServerResponse, segments: string[]) => {
  const productId = segments[2];
  const isCart = segments.length === 1;
  const isItems = segments.length === 2 && segments[1] === 'items';
  const isItem = segments.length === 3 && segments[1] === 'items' && Boolean(productId);

  if (!isCart && !isItems && !isItem) {
    return sendJson(res, 400, { error: 'Bad Request' });
  }

  const allowed = isCart ? 'GET, DELETE' : isItems ? 'POST' : 'PATCH, DELETE';
  if (!allowed.split(', ').includes(req.method ?? '')) {
    return methodNotAllowed(res, allowed);
  }

  const authenticatedReq = await requireAuth(req, res, roles);

  if (!authenticatedReq) {
    return;
  }

  if (isCart) {
    return req.method === 'GET'
      ? getCartController(authenticatedReq, res)
      : clearCartController(authenticatedReq, res);
  }

  if (isItems) {
    return addCartItemController(authenticatedReq, res);
  }

  if (req.method === 'PATCH') {
    return updateCartItemController(authenticatedReq, res, productId as string);
  }

  return removeCartItemController(authenticatedReq, res, productId as string);
};

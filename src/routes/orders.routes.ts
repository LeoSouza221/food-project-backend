import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  createOrderController,
  getOrderByIdController,
  listOrdersController,
  updateOrderStatusController,
} from '../controllers/orders.controller.js';
import { sendJson } from '../http/json.js';
import { requireAuth } from '../middlewares/require-auth.js';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const methodNotAllowed = (res: ServerResponse, allow: string) =>
  sendJson(res, 405, { error: 'Method Not Allowed' }, { Allow: allow });

export const ordersRoutes = async (
  req: IncomingMessage,
  res: ServerResponse,
  segments: string[],
) => {
  if (segments.length === 1 && segments[0] === 'orders') {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return methodNotAllowed(res, 'GET, POST');
    }

    const authenticatedReq = await requireAuth(req, res, ['admin', 'customer']);
    if (!authenticatedReq) {
      return;
    }

    return req.method === 'GET'
      ? listOrdersController(authenticatedReq, res)
      : createOrderController(authenticatedReq, res);
  }

  const orderId = segments[1];
  if (
    segments.length === 2 &&
    segments[0] === 'orders' &&
    typeof orderId === 'string' &&
    uuidPattern.test(orderId)
  ) {
    if (req.method !== 'GET') {
      return methodNotAllowed(res, 'GET');
    }

    const authenticatedReq = await requireAuth(req, res, ['admin', 'customer']);
    if (!authenticatedReq) {
      return;
    }

    return getOrderByIdController(authenticatedReq, res, orderId);
  }

  if (
    segments.length === 3 &&
    segments[0] === 'orders' &&
    typeof orderId === 'string' &&
    uuidPattern.test(orderId) &&
    segments[2] === 'status'
  ) {
    if (req.method !== 'PATCH') {
      return methodNotAllowed(res, 'PATCH');
    }

    const authenticatedReq = await requireAuth(req, res, ['admin']);
    if (!authenticatedReq) {
      return;
    }

    return updateOrderStatusController(authenticatedReq, res, orderId);
  }

  return sendJson(res, 400, { error: 'Bad Request' });
};

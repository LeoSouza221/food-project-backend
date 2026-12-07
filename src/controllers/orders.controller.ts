import type { ServerResponse } from 'node:http';
import {
  EmptyOrderCartError,
  InvalidOrderDataError,
  InvalidOrderStatusError,
  InvalidOrderStatusTransitionError,
  OrderNotFoundError,
  OrderStatusConflictError,
  OrderUserNotFoundError,
} from '../errors/order.errors.js';
import { InvalidJsonBodyError, readJsonBody, sendJson } from '../http/json.js';
import {
  createOrder,
  getOrderById,
  getOrders,
  updateOrderStatus,
} from '../services/order.service.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.js';

const mapOrderError = (res: ServerResponse, error: unknown) => {
  if (error instanceof InvalidOrderDataError) {
    return sendJson(res, 400, { error: 'Invalid order data' });
  }

  if (error instanceof InvalidOrderStatusError) {
    return sendJson(res, 400, { error: 'Invalid order status' });
  }

  if (error instanceof EmptyOrderCartError) {
    return sendJson(res, 400, { error: 'Cannot create an order from an empty cart' });
  }

  if (error instanceof OrderNotFoundError || error instanceof OrderUserNotFoundError) {
    return sendJson(res, 404, {
      error: error instanceof OrderNotFoundError ? 'Order not found' : 'User not found',
    });
  }

  if (error instanceof InvalidOrderStatusTransitionError) {
    return sendJson(res, 409, { error: 'Order status transition is not allowed' });
  }

  if (error instanceof OrderStatusConflictError) {
    return sendJson(res, 409, { error: 'Order status changed; retry the request' });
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

export const createOrderController = async (req: AuthenticatedRequest, res: ServerResponse) => {
  const parsed = await readBody(req, res);
  if (!parsed) return;

  try {
    const order = await createOrder(req.auth.userId, parsed.body);
    return sendJson(res, 201, { message: 'Order created', order });
  } catch (error) {
    return mapOrderError(res, error);
  }
};

export const listOrdersController = async (req: AuthenticatedRequest, res: ServerResponse) => {
  try {
    const orders = await getOrders(req.auth.userId, req.auth.role);
    return sendJson(res, 200, { orders });
  } catch (error) {
    return mapOrderError(res, error);
  }
};

export const getOrderByIdController = async (
  req: AuthenticatedRequest,
  res: ServerResponse,
  orderId: string,
) => {
  try {
    const order = await getOrderById(orderId, req.auth.userId, req.auth.role);
    return sendJson(res, 200, { order });
  } catch (error) {
    return mapOrderError(res, error);
  }
};

export const updateOrderStatusController = async (
  req: AuthenticatedRequest,
  res: ServerResponse,
  orderId: string,
) => {
  const parsed = await readBody(req, res);
  if (!parsed) return;

  try {
    const order = await updateOrderStatus(orderId, parsed.body);
    return sendJson(res, 200, { message: 'Order status updated', order });
  } catch (error) {
    return mapOrderError(res, error);
  }
};

import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EmptyOrderCartError,
  InvalidOrderDataError,
  InvalidOrderStatusError,
  InvalidOrderStatusTransitionError,
  OrderNotFoundError,
  OrderStatusConflictError,
  OrderUserNotFoundError,
} from '../errors/order.errors.js';
import * as service from '../services/order.service.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.js';
import type { Order } from '../types/order.js';
import {
  createOrderController,
  getOrderByIdController,
  listOrdersController,
  updateOrderStatusController,
} from './orders.controller.js';

vi.mock('../services/order.service.js', () => ({
  createOrder: vi.fn(),
  getOrders: vi.fn(),
  getOrderById: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

const order = { id: 'order-1' } as Order;

const createResponse = () => {
  let resolveResponse!: () => void;
  const responseEnded = new Promise<void>((resolve) => {
    resolveResponse = resolve;
  });
  const res = {
    writeHead: vi.fn(),
    end: vi.fn(() => resolveResponse()),
  } as unknown as ServerResponse;

  return { res, responseEnded };
};

const createRequest = (role: 'customer' | 'admin' = 'customer') => {
  const req = new EventEmitter() as AuthenticatedRequest;
  req.auth = { userId: 'user-1', role };
  return req;
};

const sendBody = async (
  controller: (req: AuthenticatedRequest, res: ServerResponse) => unknown,
  body: string,
) => {
  const req = createRequest();
  const { res, responseEnded } = createResponse();
  controller(req, res);
  req.emit('data', Buffer.from(body));
  req.emit('end');
  await responseEnded;
  return res;
};

const statusOf = (res: ServerResponse) => vi.mocked(res.writeHead).mock.calls[0]?.[0];
const bodyOf = (res: ServerResponse) => vi.mocked(res.end).mock.calls[0]?.[0];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(service.createOrder).mockResolvedValue(order);
  vi.mocked(service.getOrders).mockResolvedValue([order]);
  vi.mocked(service.getOrderById).mockResolvedValue(order);
  vi.mocked(service.updateOrderStatus).mockResolvedValue(order);
});

describe('createOrderController', () => {
  it('creates an order for the authenticated user', async () => {
    const input = { fulfillmentType: 'pickup' };
    const res = await sendBody(
      (req, response) => createOrderController(req, response),
      JSON.stringify(input),
    );

    expect(service.createOrder).toHaveBeenCalledWith('user-1', input);
    expect(statusOf(res)).toBe(201);
    expect(bodyOf(res)).toBe(JSON.stringify({ message: 'Order created', order }));
  });

  it('returns 400 for invalid JSON without calling the service', async () => {
    const res = await sendBody((req, response) => createOrderController(req, response), '{');

    expect(statusOf(res)).toBe(400);
    expect(bodyOf(res)).toBe(JSON.stringify({ error: 'Invalid JSON' }));
    expect(service.createOrder).not.toHaveBeenCalled();
  });

  it('returns 500 if reading the request body fails unexpectedly', async () => {
    const req = createRequest();
    const { res, responseEnded } = createResponse();
    const controllerPromise = createOrderController(req, res);
    req.emit('error', new Error('stream failure'));
    await Promise.all([controllerPromise, responseEnded]);

    expect(statusOf(res)).toBe(500);
    expect(bodyOf(res)).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(service.createOrder).not.toHaveBeenCalled();
  });

  it.each([
    [new InvalidOrderDataError(), 400],
    [new EmptyOrderCartError(), 400],
    [new OrderUserNotFoundError(), 404],
    [new Error('database details'), 500],
  ])('maps create errors to HTTP %i', async (error, expectedStatus) => {
    vi.mocked(service.createOrder).mockRejectedValueOnce(error);
    const res = await sendBody(
      (req, response) => createOrderController(req, response),
      JSON.stringify({ fulfillmentType: 'pickup' }),
    );

    expect(statusOf(res)).toBe(expectedStatus);
    if (expectedStatus === 500) {
      expect(bodyOf(res)).not.toContain('database details');
    }
  });
});

describe('listOrdersController', () => {
  it.each([
    ['customer', 'user-1'],
    ['admin', 'user-1'],
  ] as const)('returns orders for the authenticated %s', async (role, userId) => {
    const req = createRequest(role);
    const { res } = createResponse();

    await listOrdersController(req, res);

    expect(service.getOrders).toHaveBeenCalledWith(userId, role);
    expect(statusOf(res)).toBe(200);
    expect(bodyOf(res)).toBe(JSON.stringify({ orders: [order] }));
  });

  it('returns 500 if listing orders fails', async () => {
    vi.mocked(service.getOrders).mockRejectedValueOnce(new Error('database details'));
    const { res } = createResponse();

    await listOrdersController(createRequest(), res);

    expect(statusOf(res)).toBe(500);
    expect(bodyOf(res)).not.toContain('database details');
  });
});

describe('getOrderByIdController', () => {
  it('returns the requested order scoped to the authenticated user', async () => {
    const { res } = createResponse();

    await getOrderByIdController(createRequest(), res, 'order-1');

    expect(service.getOrderById).toHaveBeenCalledWith('order-1', 'user-1', 'customer');
    expect(statusOf(res)).toBe(200);
    expect(bodyOf(res)).toBe(JSON.stringify({ order }));
  });

  it('passes the admin role to the service', async () => {
    const { res } = createResponse();

    await getOrderByIdController(createRequest('admin'), res, 'order-1');

    expect(service.getOrderById).toHaveBeenCalledWith('order-1', 'user-1', 'admin');
  });

  it('returns 404 when the order does not exist or is not accessible', async () => {
    vi.mocked(service.getOrderById).mockRejectedValueOnce(new OrderNotFoundError());
    const { res } = createResponse();

    await getOrderByIdController(createRequest(), res, 'order-1');

    expect(statusOf(res)).toBe(404);
    expect(bodyOf(res)).toBe(JSON.stringify({ error: 'Order not found' }));
  });
});

describe('updateOrderStatusController', () => {
  it('updates order status', async () => {
    const input = { status: 'confirmed' };
    const res = await sendBody(
      (req, response) => updateOrderStatusController(req, response, 'order-1'),
      JSON.stringify(input),
    );

    expect(service.updateOrderStatus).toHaveBeenCalledWith('order-1', input);
    expect(statusOf(res)).toBe(200);
    expect(bodyOf(res)).toBe(JSON.stringify({ message: 'Order status updated', order }));
  });

  it('returns 400 for invalid JSON without calling the service', async () => {
    const res = await sendBody(
      (req, response) => updateOrderStatusController(req, response, 'order-1'),
      '{',
    );

    expect(statusOf(res)).toBe(400);
    expect(service.updateOrderStatus).not.toHaveBeenCalled();
  });

  it.each([
    [new InvalidOrderStatusError(), 400],
    [new InvalidOrderStatusTransitionError(), 409],
    [new OrderStatusConflictError(), 409],
    [new OrderNotFoundError(), 404],
    [new Error('database details'), 500],
  ])('maps status update errors to HTTP %i', async (error, expectedStatus) => {
    vi.mocked(service.updateOrderStatus).mockRejectedValueOnce(error);
    const res = await sendBody(
      (req, response) => updateOrderStatusController(req, response, 'order-1'),
      JSON.stringify({ status: 'confirmed' }),
    );

    expect(statusOf(res)).toBe(expectedStatus);
    if (expectedStatus === 500) {
      expect(bodyOf(res)).not.toContain('database details');
    }
  });
});

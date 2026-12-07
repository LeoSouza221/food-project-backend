import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createOrderController,
  getOrderByIdController,
  listOrdersController,
  updateOrderStatusController,
} from '../controllers/orders.controller.js';
import { verifyJWT } from '../services/jwt.js';
import { ordersRoutes } from './orders.routes.js';

vi.mock('../controllers/orders.controller.js', () => ({
  createOrderController: vi.fn(),
  getOrderByIdController: vi.fn(),
  listOrdersController: vi.fn(),
  updateOrderStatusController: vi.fn(),
}));

vi.mock('../services/jwt.js', () => ({ verifyJWT: vi.fn() }));

const orderId = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';
const createRequest = (method: string, authorization?: string) =>
  ({ method, headers: authorization ? { authorization } : {} }) as IncomingMessage;
const createResponse = () =>
  ({
    writeHead: vi.fn(),
    end: vi.fn(),
  }) as unknown as ServerResponse;

const controllers = [
  createOrderController,
  getOrderByIdController,
  listOrdersController,
  updateOrderStatusController,
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(verifyJWT).mockReset();
  vi.mocked(verifyJWT).mockResolvedValue({ sub: 'user-id', role: 'customer' });
});

describe('ordersRoutes', () => {
  it.each(['customer', 'admin'] as const)(
    'dispatches POST /orders to create controller for %s',
    async (role) => {
      vi.mocked(verifyJWT).mockResolvedValueOnce({ sub: 'user-id', role });
      const req = createRequest('POST', 'Bearer valid-token');
      const res = createResponse();

      await ordersRoutes(req, res, ['orders']);

      expect(createOrderController).toHaveBeenCalledOnce();
      expect(createOrderController).toHaveBeenCalledWith(req, res);
      expect(req).toHaveProperty('auth', { userId: 'user-id', role });
    },
  );

  it.each(['customer', 'admin'] as const)(
    'dispatches GET /orders to list controller for %s',
    async (role) => {
      vi.mocked(verifyJWT).mockResolvedValueOnce({ sub: 'user-id', role });
      const req = createRequest('GET', 'Bearer valid-token');
      const res = createResponse();

      await ordersRoutes(req, res, ['orders']);

      expect(listOrdersController).toHaveBeenCalledOnce();
      expect(listOrdersController).toHaveBeenCalledWith(req, res);
      expect(req).toHaveProperty('auth', { userId: 'user-id', role });
    },
  );

  it.each(['customer', 'admin'] as const)(
    'dispatches GET /orders/:id to detail controller for %s',
    async (role) => {
      vi.mocked(verifyJWT).mockResolvedValueOnce({ sub: 'user-id', role });
      const req = createRequest('GET', 'Bearer valid-token');
      const res = createResponse();

      await ordersRoutes(req, res, ['orders', orderId]);

      expect(getOrderByIdController).toHaveBeenCalledOnce();
      expect(getOrderByIdController).toHaveBeenCalledWith(req, res, orderId);
      expect(req).toHaveProperty('auth', { userId: 'user-id', role });
    },
  );

  it('dispatches PATCH /orders/:id/status to status controller for admin', async () => {
    vi.mocked(verifyJWT).mockResolvedValueOnce({ sub: 'admin-id', role: 'admin' });
    const req = createRequest('PATCH', 'Bearer admin-token');
    const res = createResponse();

    await ordersRoutes(req, res, ['orders', orderId, 'status']);

    expect(updateOrderStatusController).toHaveBeenCalledOnce();
    expect(updateOrderStatusController).toHaveBeenCalledWith(req, res, orderId);
    expect(req).toHaveProperty('auth', { userId: 'admin-id', role: 'admin' });
  });

  it.each([
    { method: 'POST', segments: ['orders'] },
    { method: 'GET', segments: ['orders'] },
    { method: 'GET', segments: ['orders', orderId] },
    { method: 'PATCH', segments: ['orders', orderId, 'status'] },
  ])('returns 401 for unauthenticated $method $segments', async ({ method, segments }) => {
    const res = createResponse();

    await ordersRoutes(createRequest(method), res, segments);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Unauthorized' }));
    controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
  });

  it.each([
    { method: 'POST', segments: ['orders'] },
    { method: 'GET', segments: ['orders'] },
    { method: 'GET', segments: ['orders', orderId] },
    { method: 'PATCH', segments: ['orders', orderId, 'status'] },
  ])('returns 401 for an invalid token on $method $segments', async ({ method, segments }) => {
    vi.mocked(verifyJWT).mockRejectedValueOnce(new Error('Invalid token'));
    const res = createResponse();

    await ordersRoutes(createRequest(method, 'Bearer invalid-token'), res, segments);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Unauthorized' }));
    controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
  });

  it('returns 403 for a customer attempting to update an order status', async () => {
    const res = createResponse();

    await ordersRoutes(createRequest('PATCH', 'Bearer customer-token'), res, [
      'orders',
      orderId,
      'status',
    ]);

    expect(res.writeHead).toHaveBeenCalledWith(403, { 'Content-Type': 'application/json' });
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Forbidden' }));
    expect(updateOrderStatusController).not.toHaveBeenCalled();
  });

  it.each([
    { method: 'PUT', segments: ['orders'], allow: 'GET, POST' },
    { method: 'DELETE', segments: ['orders', orderId], allow: 'GET' },
    { method: 'GET', segments: ['orders', orderId, 'status'], allow: 'PATCH' },
    { method: 'POST', segments: ['orders', orderId, 'status'], allow: 'PATCH' },
  ])('returns 405 for $method $segments with Allow $allow', async ({ method, segments, allow }) => {
    const res = createResponse();

    await ordersRoutes(createRequest(method, 'Bearer valid-token'), res, segments);

    expect(res.writeHead).toHaveBeenCalledWith(405, {
      'Content-Type': 'application/json',
      Allow: allow,
    });
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Method Not Allowed' }));
    expect(verifyJWT).not.toHaveBeenCalled();
    controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
  });

  it.each([
    { segments: ['orders', 'not-a-uuid'] },
    { segments: ['orders', ''] },
    { segments: ['orders', orderId, 'other'] },
    { segments: ['orders', orderId, 'status', 'extra'] },
    { segments: ['orders', 'not-a-uuid', 'status'] },
    { segments: ['orders', orderId, ''] },
  ])('returns 400 for malformed route $segments before authentication', async ({ segments }) => {
    const res = createResponse();

    await ordersRoutes(createRequest('GET', 'Bearer valid-token'), res, segments);

    expect(res.writeHead).toHaveBeenCalledWith(400, { 'Content-Type': 'application/json' });
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: 'Bad Request' }));
    expect(verifyJWT).not.toHaveBeenCalled();
    controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
  });
});

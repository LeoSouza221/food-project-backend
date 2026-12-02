import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addCartItemController,
  clearCartController,
  getCartController,
  removeCartItemController,
  updateCartItemController,
} from '../controllers/cart.controller.js';
import { verifyJWT } from '../services/jwt.js';
import { cartRoutes } from './cart.routes.js';

vi.mock('../controllers/cart.controller.js', () => ({
  addCartItemController: vi.fn(),
  clearCartController: vi.fn(),
  getCartController: vi.fn(),
  removeCartItemController: vi.fn(),
  updateCartItemController: vi.fn(),
}));

vi.mock('../services/jwt.js', () => ({ verifyJWT: vi.fn() }));

const createRequest = (method: string, authorization?: string) =>
  ({ method, headers: authorization ? { authorization } : {} }) as IncomingMessage;
const createResponse = () =>
  ({
    writeHead: vi.fn(),
    end: vi.fn(),
  }) as unknown as ServerResponse;

const controllers = [
  addCartItemController,
  clearCartController,
  getCartController,
  removeCartItemController,
  updateCartItemController,
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(verifyJWT).mockReset();
  vi.mocked(verifyJWT).mockResolvedValue({ sub: 'user-id', role: 'customer' });
});

describe('cartRoutes', () => {
  it('dispatches GET /cart', async () => {
    const req = createRequest('GET', 'Bearer token');
    const res = createResponse();

    await cartRoutes(req, res, ['cart']);

    expect(getCartController).toHaveBeenCalledWith(req, res);
    expect(req).toHaveProperty('auth', { userId: 'user-id', role: 'customer' });
  });

  it('dispatches DELETE /cart', async () => {
    const req = createRequest('DELETE', 'Bearer token');
    const res = createResponse();

    await cartRoutes(req, res, ['cart']);

    expect(clearCartController).toHaveBeenCalledWith(req, res);
  });

  it('dispatches POST /cart/items', async () => {
    const req = createRequest('POST', 'Bearer token');
    const res = createResponse();

    await cartRoutes(req, res, ['cart', 'items']);

    expect(addCartItemController).toHaveBeenCalledWith(req, res);
  });

  it('dispatches PATCH /cart/items/:productId', async () => {
    const req = createRequest('PATCH', 'Bearer token');
    const res = createResponse();

    await cartRoutes(req, res, ['cart', 'items', 'abc']);

    expect(updateCartItemController).toHaveBeenCalledWith(req, res, 'abc');
  });

  it('dispatches DELETE /cart/items/:productId', async () => {
    const req = createRequest('DELETE', 'Bearer token');
    const res = createResponse();

    await cartRoutes(req, res, ['cart', 'items', 'abc']);

    expect(removeCartItemController).toHaveBeenCalledWith(req, res, 'abc');
  });

  it('allows admins', async () => {
    vi.mocked(verifyJWT).mockResolvedValueOnce({ sub: 'admin-id', role: 'admin' });

    await cartRoutes(createRequest('GET', 'Bearer token'), createResponse(), ['cart']);

    expect(getCartController).toHaveBeenCalledOnce();
  });

  it.each([
    ['GET', ['cart']],
    ['DELETE', ['cart']],
    ['POST', ['cart', 'items']],
    ['PATCH', ['cart', 'items', 'abc']],
    ['DELETE', ['cart', 'items', 'abc']],
  ])('responds 401 for %s %j without credentials', async (method, segments) => {
    const res = createResponse();

    await cartRoutes(createRequest(method as string), res, segments as string[]);

    expect(res.writeHead).toHaveBeenCalledWith(401, expect.anything());
    controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
  });

  it('responds 401 for an invalid token', async () => {
    vi.mocked(verifyJWT).mockRejectedValueOnce(new Error('invalid'));
    const res = createResponse();

    await cartRoutes(createRequest('GET', 'Bearer bad'), res, ['cart']);

    expect(res.writeHead).toHaveBeenCalledWith(401, expect.anything());
    expect(getCartController).not.toHaveBeenCalled();
  });

  it.each([
    ['POST', ['cart'], 'GET, DELETE'],
    ['PUT', ['cart', 'items'], 'POST'],
    ['GET', ['cart', 'items'], 'POST'],
    ['POST', ['cart', 'items', 'abc'], 'PATCH, DELETE'],
  ])('responds 405 for %s %j', async (method, segments, allow) => {
    const res = createResponse();

    await cartRoutes(createRequest(method as string, 'Bearer token'), res, segments as string[]);

    expect(res.writeHead).toHaveBeenCalledWith(405, expect.objectContaining({ Allow: allow }));
    controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
  });

  it.each([[['cart', 'other']], [['cart', 'items', 'abc', 'extra']], [['cart', 'other', 'abc']]])(
    'responds 400 for the invalid path %j',
    async (segments) => {
      const res = createResponse();

      await cartRoutes(createRequest('GET', 'Bearer token'), res, segments);

      expect(res.writeHead).toHaveBeenCalledWith(400, expect.anything());
      controllers.forEach((controller) => expect(controller).not.toHaveBeenCalled());
    },
  );
});

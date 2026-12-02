import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CartItemNotFoundError,
  CartItemQuantityLimitError,
  CartProductNotFoundError,
  InvalidCartItemDataError,
} from '../errors/cart.errors.js';
import * as service from '../services/cart.service.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.js';
import {
  addCartItemController,
  clearCartController,
  getCartController,
  removeCartItemController,
  updateCartItemController,
} from './cart.controller.js';

vi.mock('../services/cart.service.js', () => ({
  getCart: vi.fn(),
  addCartItem: vi.fn(),
  updateCartItem: vi.fn(),
  removeCartItem: vi.fn(),
  clearCart: vi.fn(),
}));

const cart = { items: [], total: 0 };
const productId = '3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b';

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

const createRequest = () => {
  const req = new EventEmitter() as AuthenticatedRequest;
  req.auth = { userId: 'user-1', role: 'customer' };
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

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(service.getCart).mockResolvedValue(cart);
  vi.mocked(service.addCartItem).mockResolvedValue(cart);
  vi.mocked(service.updateCartItem).mockResolvedValue(cart);
  vi.mocked(service.removeCartItem).mockResolvedValue(cart);
  vi.mocked(service.clearCart).mockResolvedValue(cart);
});

describe('cart controller', () => {
  it('returns the cart of the authenticated user', async () => {
    const { res } = createResponse();

    await getCartController(createRequest(), res);

    expect(service.getCart).toHaveBeenCalledWith('user-1');
    expect(statusOf(res)).toBe(200);
  });

  it('returns 500 when listing fails unexpectedly', async () => {
    vi.mocked(service.getCart).mockRejectedValue(new Error('db'));
    const { res } = createResponse();

    await getCartController(createRequest(), res);

    expect(statusOf(res)).toBe(500);
    expect(vi.mocked(res.end).mock.calls[0]?.[0]).not.toContain('db');
  });

  it('adds an item and responds 201', async () => {
    const res = await sendBody(
      (req, response) => addCartItemController(req, response),
      JSON.stringify({ productId, quantity: 1 }),
    );

    expect(service.addCartItem).toHaveBeenCalledWith('user-1', { productId, quantity: 1 });
    expect(statusOf(res)).toBe(201);
  });

  it('responds 400 for invalid JSON on add', async () => {
    const res = await sendBody((req, response) => addCartItemController(req, response), '{');

    expect(statusOf(res)).toBe(400);
    expect(service.addCartItem).not.toHaveBeenCalled();
  });

  it.each([
    [new InvalidCartItemDataError(), 400],
    [new CartProductNotFoundError(), 404],
    [new CartItemQuantityLimitError(), 409],
    [new Error('boom'), 500],
  ])('maps add error %s to %i', async (error, status) => {
    vi.mocked(service.addCartItem).mockRejectedValue(error);

    const res = await sendBody(
      (req, response) => addCartItemController(req, response),
      JSON.stringify({ productId, quantity: 1 }),
    );

    expect(statusOf(res)).toBe(status);
  });

  it('updates an item quantity', async () => {
    const res = await sendBody(
      (req, response) => updateCartItemController(req, response, productId),
      JSON.stringify({ quantity: 2 }),
    );

    expect(service.updateCartItem).toHaveBeenCalledWith('user-1', productId, { quantity: 2 });
    expect(statusOf(res)).toBe(200);
  });

  it('maps CartItemNotFoundError to 404 on update', async () => {
    vi.mocked(service.updateCartItem).mockRejectedValue(new CartItemNotFoundError());

    const res = await sendBody(
      (req, response) => updateCartItemController(req, response, productId),
      JSON.stringify({ quantity: 2 }),
    );

    expect(statusOf(res)).toBe(404);
  });

  it('rejects an invalid product id on update and remove', async () => {
    const first = createResponse();
    const second = createResponse();

    await updateCartItemController(createRequest(), first.res, 'abc');
    await removeCartItemController(createRequest(), second.res, 'abc');

    expect(statusOf(first.res)).toBe(400);
    expect(statusOf(second.res)).toBe(400);
    expect(service.updateCartItem).not.toHaveBeenCalled();
    expect(service.removeCartItem).not.toHaveBeenCalled();
  });

  it('removes an item', async () => {
    const { res } = createResponse();

    await removeCartItemController(createRequest(), res, productId);

    expect(service.removeCartItem).toHaveBeenCalledWith('user-1', productId);
    expect(statusOf(res)).toBe(200);
  });

  it('maps CartItemNotFoundError to 404 on remove', async () => {
    vi.mocked(service.removeCartItem).mockRejectedValue(new CartItemNotFoundError());
    const { res } = createResponse();

    await removeCartItemController(createRequest(), res, productId);

    expect(statusOf(res)).toBe(404);
  });

  it('clears the cart', async () => {
    const { res } = createResponse();

    await clearCartController(createRequest(), res);

    expect(service.clearCart).toHaveBeenCalledWith('user-1');
    expect(statusOf(res)).toBe(200);
  });
});

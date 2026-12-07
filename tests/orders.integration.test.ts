import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config/config.js';
import { pool } from '../src/database/pool.js';
import { generateJWT } from '../src/services/jwt.js';
import type { OrderFulfillmentType } from '../src/types/order.js';
import type { UserRole } from '../src/types/user.js';

const app = createApp();
const userIds: string[] = [];
const productIds: string[] = [];
const orderIds: string[] = [];
let baseUrl: string;
let categoryId: number;

type TestUser = {
  id: string;
  role: UserRole;
  token: string;
};

const deliveryAddress = {
  street: 'Rua Exemplo',
  number: '123',
  neighborhood: 'Centro',
  city: 'Maringá',
  state: 'PR',
  complement: 'Apartamento 2',
};

const toCents = (value: string | number): number => Math.round(Number(value) * 100);

const request = (method: string, path: string, authorization?: string, body?: unknown) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(authorization ? { Authorization: authorization } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const createTestUser = async (role: UserRole = 'customer'): Promise<TestUser> => {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (name, email, phone, password_hash, role, address_street, address_number,
       address_city, address_state, address_neighborhood)
     VALUES ('Orders Integration', $1, $2, 'test-hash', $3, 'Rua Exemplo', '1',
       'Maringá', 'PR', 'Centro')
     RETURNING id`,
    [
      `orders-${randomUUID()}@example.com`,
      randomInt(10_000_000_000, 99_999_999_999).toString(),
      role,
    ],
  );
  const user = rows[0];

  if (!user) {
    throw new Error('Could not create the orders integration user.');
  }

  userIds.push(user.id);
  return {
    id: user.id,
    role,
    token: `Bearer ${await generateJWT(user.id, role)}`,
  };
};

const createTestProduct = async (name: string, price: number): Promise<string> => {
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO products (name, price, category_id) VALUES ($1, $2, $3) RETURNING id',
    [name, price, categoryId],
  );
  const product = rows[0];

  if (!product) {
    throw new Error('Could not create the orders integration product.');
  }

  productIds.push(product.id);
  return product.id;
};

const addToCart = async (user: TestUser, productId: string, quantity = 1): Promise<void> => {
  const response = await request('POST', '/cart/items', user.token, { productId, quantity });
  expect(response.status).toBe(201);
};

const createOrder = async (
  user: TestUser,
  input: {
    fulfillmentType: OrderFulfillmentType;
    deliveryAddress?: typeof deliveryAddress;
    notes?: string;
  },
) => {
  const response = await request('POST', '/orders', user.token, input);
  const data = await response.json();

  if (response.status === 201) {
    orderIds.push(data.order.id);
  }

  return { response, data };
};

const createPickupOrder = async (user: TestUser, productName: string, price: number) => {
  const productId = await createTestProduct(productName, price);
  await addToCart(user, productId);
  return createOrder(user, { fulfillmentType: 'pickup' });
};

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    app.listen(0, resolve);
  });

  const address = app.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not determine the orders integration server address.');
  }

  baseUrl = `http://127.0.0.1:${address.port}`;

  const { rows } = await pool.query<{ id: number }>(
    "INSERT INTO categories (name) VALUES ('Orders Integration') RETURNING id",
  );
  const category = rows[0];

  if (!category) {
    throw new Error('Could not create the orders integration category.');
  }

  categoryId = category.id;
});

afterAll(async () => {
  try {
    if (orderIds.length > 0) {
      await pool.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orderIds]);
    }

    if (userIds.length > 0) {
      await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [userIds]);
    }

    if (productIds.length > 0) {
      await pool.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [productIds]);
    }

    if (categoryId) {
      await pool.query('DELETE FROM categories WHERE id = $1', [categoryId]);
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      app.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }
});

describe('Orders API integration', () => {
  it('creates a delivery order with its address, configured fee, and total', async () => {
    const user = await createTestUser();
    const productId = await createTestProduct('Delivery burger', 12.35);
    await addToCart(user, productId, 2);

    const { response, data } = await createOrder(user, {
      fulfillmentType: 'delivery',
      deliveryAddress,
      notes: 'Entregar na portaria',
    });

    expect(response.status).toBe(201);
    expect(data.order).toMatchObject({
      userId: user.id,
      status: 'pending',
      fulfillmentType: 'delivery',
      deliveryAddress,
      notes: 'Entregar na portaria',
      items: [
        {
          productId,
          productName: 'Delivery burger',
          quantity: 2,
        },
      ],
    });
    expect(toCents(data.order.subtotal)).toBe(2470);
    expect(toCents(data.order.deliveryFee)).toBe(toCents(config.deliveryFee.fee));
    expect(toCents(data.order.total)).toBe(2470 + toCents(config.deliveryFee.fee));
    expect(toCents(data.order.items[0].unitPrice)).toBe(1235);
    expect(toCents(data.order.items[0].subtotal)).toBe(2470);

    const { rows } = await pool.query<{
      subtotal: string;
      delivery_fee: string;
      total: string;
    }>('SELECT subtotal, delivery_fee, total FROM orders WHERE id = $1', [data.order.id]);
    const persistedOrder = rows[0];
    if (!persistedOrder) {
      throw new Error('The created delivery order was not persisted.');
    }

    expect(toCents(persistedOrder.subtotal)).toBe(2470);
    expect(toCents(persistedOrder.delivery_fee)).toBe(toCents(config.deliveryFee.fee));
    expect(toCents(persistedOrder.total)).toBe(2470 + toCents(config.deliveryFee.fee));
  });

  it('creates a pickup order with a zero delivery fee', async () => {
    const user = await createTestUser();
    const { response, data } = await createPickupOrder(user, 'Pickup sandwich', 8.75);

    expect(response.status).toBe(201);
    expect(data.order).toMatchObject({
      fulfillmentType: 'pickup',
      deliveryAddress: null,
    });
    expect(toCents(data.order.subtotal)).toBe(875);
    expect(toCents(data.order.deliveryFee)).toBe(0);
    expect(toCents(data.order.total)).toBe(875);
  });

  it('empties the cart after a successful checkout', async () => {
    const user = await createTestUser();
    const productId = await createTestProduct('Cart cleanup item', 4.25);
    await addToCart(user, productId, 3);

    const { response } = await createOrder(user, { fulfillmentType: 'pickup' });
    expect(response.status).toBe(201);

    const cartResponse = await request('GET', '/cart', user.token);

    expect(cartResponse.status).toBe(200);
    expect(await cartResponse.json()).toEqual({ cart: { items: [], total: 0 } });

    const { rows } = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM cart_items ci
       JOIN carts c ON c.id = ci.cart_id
       WHERE c.user_id = $1`,
      [user.id],
    );
    expect(Number(rows[0]?.count)).toBe(0);
  });

  it('preserves product name and price snapshots after the catalog changes', async () => {
    const user = await createTestUser();
    const admin = await createTestUser('admin');
    const productId = await createTestProduct('Original name', 6.25);
    await addToCart(user, productId, 3);
    const { response, data } = await createOrder(user, { fulfillmentType: 'pickup' });

    expect(response.status).toBe(201);

    const updateResponse = await request('PATCH', `/products/${productId}`, admin.token, {
      name: 'Updated name',
      price: 99.99,
    });
    expect(updateResponse.status).toBe(200);

    const detailResponse = await request('GET', `/orders/${data.order.id}`, user.token);
    const detail = await detailResponse.json();

    expect(detailResponse.status).toBe(200);
    expect(detail.order.items[0]).toMatchObject({
      productId,
      productName: 'Original name',
      quantity: 3,
    });
    expect(toCents(detail.order.items[0].unitPrice)).toBe(625);
    expect(toCents(detail.order.items[0].subtotal)).toBe(1875);

    const { rows } = await pool.query<{
      product_id: string;
      product_name: string;
      unit_price: string;
      quantity: number;
      subtotal: string;
      current_product_name: string;
      current_product_price: string;
    }>(
      `SELECT oi.product_id, oi.product_name, oi.unit_price, oi.quantity, oi.subtotal,
              p.name AS current_product_name, p.price AS current_product_price
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = $1`,
      [data.order.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      product_id: productId,
      product_name: 'Original name',
      quantity: 3,
      current_product_name: 'Updated name',
    });
    expect(toCents(rows[0]!.unit_price)).toBe(625);
    expect(toCents(rows[0]!.subtotal)).toBe(1875);
    expect(toCents(rows[0]!.current_product_price)).toBe(9999);
  });

  it('allows customer and admin checkout while scoping customer reads to their own orders', async () => {
    const customer = await createTestUser();
    const otherCustomer = await createTestUser();
    const admin = await createTestUser('admin');

    const customerOrder = await createPickupOrder(customer, 'Customer order item', 3.5);
    const otherOrder = await createPickupOrder(otherCustomer, 'Other order item', 5.5);
    const adminOrder = await createPickupOrder(admin, 'Admin order item', 7.5);

    expect(customerOrder.response.status).toBe(201);
    expect(otherOrder.response.status).toBe(201);
    expect(adminOrder.response.status).toBe(201);

    const customerListResponse = await request('GET', '/orders', customer.token);
    const customerList = await customerListResponse.json();
    expect(customerListResponse.status).toBe(200);
    expect(customerList.orders.map((order: { id: string }) => order.id)).toEqual([
      customerOrder.data.order.id,
    ]);

    const otherOrderResponse = await request(
      'GET',
      `/orders/${otherOrder.data.order.id}`,
      customer.token,
    );
    expect(otherOrderResponse.status).toBe(404);

    const adminListResponse = await request('GET', '/orders', admin.token);
    const adminList = await adminListResponse.json();
    expect(adminListResponse.status).toBe(200);
    expect(adminList.orders.map((order: { id: string }) => order.id)).toEqual(
      expect.arrayContaining([
        customerOrder.data.order.id,
        otherOrder.data.order.id,
        adminOrder.data.order.id,
      ]),
    );

    const adminDetailResponse = await request(
      'GET',
      `/orders/${otherOrder.data.order.id}`,
      admin.token,
    );
    expect(adminDetailResponse.status).toBe(200);

    const forbiddenUpdate = await request(
      'PATCH',
      `/orders/${customerOrder.data.order.id}/status`,
      customer.token,
      { status: 'confirmed' },
    );
    expect(forbiddenUpdate.status).toBe(403);

    const unchangedOrder = await request(
      'GET',
      `/orders/${customerOrder.data.order.id}`,
      customer.token,
    );
    expect((await unchangedOrder.json()).order.status).toBe('pending');
  });

  it.each([
    ['POST', '/orders', { fulfillmentType: 'pickup' }],
    ['GET', '/orders', undefined],
    ['GET', '/orders/00000000-0000-4000-8000-000000000000', undefined],
    ['PATCH', '/orders/00000000-0000-4000-8000-000000000000/status', { status: 'confirmed' }],
  ])('requires valid credentials for %s %s', async (method, path, body) => {
    for (const authorization of [undefined, 'Bearer invalid-token']) {
      const response = await request(method, path, authorization, body);

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('allows only the configured status transitions', async () => {
    const user = await createTestUser();
    const admin = await createTestUser('admin');
    const { response, data } = await createPickupOrder(user, 'Status item', 10);
    expect(response.status).toBe(201);

    const orderPath = `/orders/${data.order.id}/status`;
    const invalidJump = await request('PATCH', orderPath, admin.token, { status: 'ready' });
    expect(invalidJump.status).toBe(409);

    for (const status of ['confirmed', 'preparing', 'ready', 'completed']) {
      const updateResponse = await request('PATCH', orderPath, admin.token, { status });
      expect(updateResponse.status).toBe(200);
      expect((await updateResponse.json()).order.status).toBe(status);
    }

    const terminalTransition = await request('PATCH', orderPath, admin.token, {
      status: 'cancelled',
    });
    expect(terminalTransition.status).toBe(409);
    expect((await terminalTransition.json()).error).toBe('Order status transition is not allowed');
  });

  it('allows only one of two simultaneous checkouts for the same cart', async () => {
    const user = await createTestUser();
    const productId = await createTestProduct('Concurrent checkout item', 5);
    await addToCart(user, productId, 1);
    const input = { fulfillmentType: 'pickup' };

    const outcomes = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const response = await request('POST', '/orders', user.token, input);
        return { status: response.status, data: await response.json() };
      }),
    );

    const created = outcomes.filter((outcome) => outcome.status === 201);
    const rejected = outcomes.filter((outcome) => outcome.status === 400);
    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    orderIds.push(created[0]!.data.order.id);
    expect(rejected[0]!.data).toEqual({ error: 'Cannot create an order from an empty cart' });

    const ordersForUser = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM orders WHERE user_id = $1',
      [user.id],
    );
    expect(Number(ordersForUser.rows[0]?.count)).toBe(1);

    const cartResponse = await request('GET', '/cart', user.token);
    expect((await cartResponse.json()).cart).toEqual({ items: [], total: 0 });
  });

  it('allows only one of two simultaneous updates based on the same status', async () => {
    const user = await createTestUser();
    const admin = await createTestUser('admin');
    const { response, data } = await createPickupOrder(user, 'Concurrent status item', 10);
    expect(response.status).toBe(201);

    const statusPath = `/orders/${data.order.id}/status`;
    const outcomes = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const updateResponse = await request('PATCH', statusPath, admin.token, {
          status: 'confirmed',
        });
        return { status: updateResponse.status, data: await updateResponse.json() };
      }),
    );

    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([200, 409]);
    expect(outcomes.find((outcome) => outcome.status === 409)?.data.error).toMatch(
      /Order status (changed|transition is not allowed)/,
    );

    const detailResponse = await request('GET', `/orders/${data.order.id}`, user.token);
    expect((await detailResponse.json()).order.status).toBe('confirmed');
  });

  it('rejects invalid order data and unsupported methods', async () => {
    const user = await createTestUser();
    const validAddress = { ...deliveryAddress };

    for (const payload of [
      { fulfillmentType: 'delivery', deliveryAddress: { ...validAddress, state: 'XX' } },
      {
        fulfillmentType: 'delivery',
        deliveryAddress: {
          ...validAddress,
          complement: 'x'.repeat(101),
        },
      },
      { fulfillmentType: 'pickup', notes: 'x'.repeat(1001) },
      { fulfillmentType: 'pickup', unexpected: true },
    ]) {
      const response = await request('POST', '/orders', user.token, payload);
      expect(response.status).toBe(400);
    }

    const unsupportedMethod = await request('PUT', '/orders', user.token);
    expect(unsupportedMethod.status).toBe(405);
    expect(unsupportedMethod.headers.get('allow')).toBe('GET, POST');
  });
});

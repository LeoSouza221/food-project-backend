import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/database/pool.js';
import { generateJWT } from '../src/services/jwt.js';

const app = createApp();
let baseUrl: string;
let categoryId: number;
let userId: string;
let otherUserId: string;
let productId: string;
let token: string;
let otherToken: string;

const createUser = async (suffix: string) => {
  const unique = `${Date.now()}${suffix}`;
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (name, email, phone, password_hash, address_street, address_number,
       address_city, address_state, address_neighborhood)
     VALUES ('Cart Test', $1, $2, 'hash', 'Street', '1', 'City', 'SP', 'Center')
     RETURNING id`,
    [`cart-${unique}@example.com`, `119${unique.slice(-8)}`],
  );
  const user = rows[0];
  if (!user) throw new Error('Could not create the cart test user.');
  return user.id;
};

const request = (method: string, path: string, authorization?: string, body?: unknown) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(authorization ? { Authorization: authorization } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    app.listen(0, resolve);
  });

  const address = app.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not determine the test server address.');
  }

  baseUrl = `http://127.0.0.1:${address.port}`;

  const category = await pool.query<{ id: number }>(
    "INSERT INTO categories (name) VALUES ('Cart test category') RETURNING id",
  );
  categoryId = category.rows[0]!.id;
  const product = await pool.query<{ id: string }>(
    "INSERT INTO products (name, price, category_id) VALUES ('Cart test product', 10.10, $1) RETURNING id",
    [categoryId],
  );
  productId = product.rows[0]!.id;
  userId = await createUser('1');
  otherUserId = await createUser('2');
  token = `Bearer ${await generateJWT(userId, 'customer')}`;
  otherToken = `Bearer ${await generateJWT(otherUserId, 'customer')}`;
});

afterAll(async () => {
  try {
    await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[userId, otherUserId]]);
    await pool.query('DELETE FROM products WHERE id = $1', [productId]);
    await pool.query('DELETE FROM categories WHERE id = $1', [categoryId]);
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

describe('Cart API integration', () => {
  it.each([
    ['GET', '/cart'],
    ['DELETE', '/cart'],
    ['POST', '/cart/items'],
    ['PATCH', '/cart/items/3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b'],
    ['DELETE', '/cart/items/3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b'],
  ])('rejects %s %s without a valid token', async (method, path) => {
    for (const authorization of [undefined, 'Bearer invalid-token']) {
      const response = await request(method, path, authorization);

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('returns an empty cart initially', async () => {
    const response = await request('GET', '/cart', token);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ cart: { items: [], total: 0 } });
  });

  it('adds a product, accumulating the quantity on repeated adds', async () => {
    const first = await request('POST', '/cart/items', token, { productId, quantity: 2 });
    expect(first.status).toBe(201);

    const second = await request('POST', '/cart/items', token, { productId, quantity: 1 });
    const data = await second.json();

    expect(second.status).toBe(201);
    expect(data.cart).toEqual({
      items: [
        { productId, name: 'Cart test product', unitPrice: 10.1, quantity: 3, subtotal: 30.3 },
      ],
      total: 30.3,
    });
  });

  it('keeps carts isolated between users', async () => {
    const response = await request('GET', '/cart', otherToken);

    expect((await response.json()).cart.items).toEqual([]);

    await request('POST', '/cart/items', otherToken, { productId, quantity: 4 });
    await request('PATCH', `/cart/items/${productId}`, otherToken, { quantity: 7 });

    const mine = (await (await request('GET', '/cart', token)).json()).cart;
    const theirs = (await (await request('GET', '/cart', otherToken)).json()).cart;
    expect(mine.items[0].quantity).toBe(3);
    expect(theirs.items[0].quantity).toBe(7);
    expect(theirs.total).toBe(70.7);
  });

  it('rejects quantities above the limit when accumulating', async () => {
    const response = await request('POST', '/cart/items', token, { productId, quantity: 99 });

    expect(response.status).toBe(409);
  });

  it.each([
    [{ productId, quantity: 0 }],
    [{ productId, quantity: 100 }],
    [{ productId, quantity: 1.5 }],
    [{ productId: 'invalid', quantity: 1 }],
    [{ productId, quantity: 1, extra: true }],
    [{}],
  ])('rejects the invalid add payload %j', async (payload) => {
    const response = await request('POST', '/cart/items', token, payload);

    expect(response.status).toBe(400);
  });

  it('rejects invalid JSON', async () => {
    const response = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: '{',
    });

    expect(response.status).toBe(400);
  });

  it('responds 404 when adding an unknown product', async () => {
    const response = await request('POST', '/cart/items', token, {
      productId: '00000000-0000-4000-8000-000000000000',
      quantity: 1,
    });

    expect(response.status).toBe(404);
  });

  it('updates the quantity', async () => {
    const response = await request('PATCH', `/cart/items/${productId}`, token, { quantity: 5 });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.cart.items[0].quantity).toBe(5);
    expect(data.cart.total).toBe(50.5);
  });

  it.each([[{ quantity: 0 }], [{}], [{ quantity: 1, productId: 'x' }]])(
    'rejects the invalid update payload %j',
    async (payload) => {
      const response = await request('PATCH', `/cart/items/${productId}`, token, payload);

      expect(response.status).toBe(400);
    },
  );

  it('responds 400 for a malformed product id', async () => {
    const response = await request('PATCH', '/cart/items/abc', token, { quantity: 1 });

    expect(response.status).toBe(400);
  });

  it('responds 404 when updating or removing an item not in the cart', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';

    expect((await request('PATCH', `/cart/items/${missing}`, token, { quantity: 1 })).status).toBe(
      404,
    );
    expect((await request('DELETE', `/cart/items/${missing}`, token)).status).toBe(404);
  });

  it('responds 405 with Allow for unsupported methods', async () => {
    const response = await request('PUT', '/cart', token);

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, DELETE');
  });

  it('responds 409 when deleting a product that is in a cart', async () => {
    const adminToken = `Bearer ${await generateJWT('cart-test-admin', 'admin')}`;
    const response = await request('DELETE', `/products/${productId}`, adminToken);

    expect(response.status).toBe(409);
    const stillThere = await pool.query('SELECT 1 FROM products WHERE id = $1', [productId]);
    expect(stillThere.rowCount).toBe(1);
    expect((await (await request('GET', '/cart', token)).json()).cart.items).toHaveLength(1);
  });

  it('removes a product', async () => {
    const response = await request('DELETE', `/cart/items/${productId}`, token);

    expect(response.status).toBe(200);
    expect((await response.json()).cart).toEqual({ items: [], total: 0 });
  });

  it('clears only the items of the requesting user', async () => {
    await request('POST', '/cart/items', token, { productId, quantity: 1 });

    const response = await request('DELETE', '/cart', token);

    expect(response.status).toBe(200);
    expect((await response.json()).cart).toEqual({ items: [], total: 0 });

    const theirs = (await (await request('GET', '/cart', otherToken)).json()).cart;
    expect(theirs.items).toHaveLength(1);
    expect(theirs.items[0].quantity).toBe(7);
  });
});

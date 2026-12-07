import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { pool } from '../database/pool.js';
import {
  EmptyOrderCartError,
  OrderNotFoundError,
  OrderStatusConflictError,
  OrderUserNotFoundError,
} from '../errors/order.errors.js';
import type { OrderItemRow, OrderRow } from '../types/order.js';
import {
  createOrderRepository,
  getOrderByIdRepository,
  getOrdersRepository,
  getOrderStatusRepository,
  updateOrderStatusRepository,
} from './orders.repository.js';

vi.mock('../database/pool.js', () => ({
  pool: {
    connect: vi.fn(),
    query: vi.fn(),
  },
}));

const mockPoolQuery = vi.mocked(pool.query) as unknown as ReturnType<typeof vi.fn>;
const mockConnect = vi.mocked(pool.connect) as unknown as ReturnType<typeof vi.fn>;
const mockClientQuery = vi.fn() as unknown as ReturnType<typeof vi.fn>;
const mockRelease = vi.fn();
const mockClient = {
  query: mockClientQuery,
  release: mockRelease,
} as unknown as PoolClient;

const result = <T extends QueryResultRow>(rows: T[], rowCount = rows.length): QueryResult<T> =>
  ({ rows, rowCount }) as unknown as QueryResult<T>;

const orderRow: OrderRow = {
  id: 'order-1',
  user_id: 'user-1',
  status: 'pending',
  fulfillment_type: 'delivery',
  delivery_address: {
    street: 'Rua Exemplo',
    number: '123',
    neighborhood: 'Centro',
    city: 'Maringá',
    state: 'PR',
  },
  subtotal: '30.00',
  delivery_fee: '4.50',
  total: '34.50',
  notes: 'Entregar na portaria',
  created_at: '2026-01-01T10:00:00.000Z',
  updated_at: '2026-01-01T10:00:00.000Z',
};

const orderItemRow: OrderItemRow = {
  id: 'item-1',
  order_id: 'order-1',
  product_id: 'product-1',
  product_name: 'Hambúrguer',
  quantity: 2,
  unit_price: '12.50',
  subtotal: '25.00',
};

beforeEach(() => {
  vi.resetAllMocks();
  mockConnect.mockResolvedValue(mockClient);
});

describe('createOrderRepository', () => {
  it('creates an order from the cart and empties the cart in one transaction', async () => {
    const cartItems = [
      {
        product_id: 'product-1',
        product_name: 'Hambúrguer',
        unit_price: '12.50',
        quantity: 2,
      },
      {
        product_id: 'product-2',
        product_name: 'Suco',
        unit_price: '5.00',
        quantity: 1,
      },
    ];
    const savedOrder: OrderRow = {
      ...orderRow,
      subtotal: '30.00',
      delivery_fee: '4.50',
      total: '34.50',
    };
    const savedItemOne = orderItemRow;
    const savedItemTwo: OrderItemRow = {
      ...orderItemRow,
      id: 'item-2',
      product_id: 'product-2',
      product_name: 'Suco',
      quantity: 1,
      unit_price: '5.00',
      subtotal: '5.00',
    };
    mockClientQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'cart-1' }]))
      .mockResolvedValueOnce(result(cartItems))
      .mockResolvedValueOnce(result([savedOrder]))
      .mockResolvedValueOnce(result([savedItemOne]))
      .mockResolvedValueOnce(result([savedItemTwo]))
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([]));

    const order = await createOrderRepository(
      'user-1',
      {
        fulfillmentType: 'delivery',
        deliveryAddress: {
          street: 'Rua Exemplo',
          number: '123',
          neighborhood: 'Centro',
          city: 'Maringá',
          state: 'PR',
        },
        notes: 'Entregar na portaria',
      },
      4.5,
    );

    expect(order).toMatchObject({
      id: 'order-1',
      userId: 'user-1',
      subtotal: 30,
      deliveryFee: 4.5,
      total: 34.5,
      items: [
        { id: 'item-1', productId: 'product-1', subtotal: 25 },
        { id: 'item-2', productId: 'product-2', subtotal: 5 },
      ],
    });
    expect(mockClientQuery).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(mockClientQuery).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE OF ci, p'), [
      'cart-1',
    ]);
    expect(mockClientQuery).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM cart_items'),
      ['cart-1'],
    );
    expect(mockClientQuery).toHaveBeenLastCalledWith('COMMIT');
    expect(mockRelease).toHaveBeenCalledOnce();
  });

  it('uses zero delivery fee and no delivery address for pickup orders', async () => {
    mockClientQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'cart-1' }]))
      .mockResolvedValueOnce(
        result([
          {
            product_id: 'product-1',
            product_name: 'Hambúrguer',
            unit_price: '12.50',
            quantity: 1,
          },
        ]),
      )
      .mockResolvedValueOnce(
        result([{ ...orderRow, fulfillment_type: 'pickup', delivery_address: null }]),
      )
      .mockResolvedValueOnce(result([orderItemRow]))
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([]));

    await createOrderRepository('user-1', { fulfillmentType: 'pickup' }, 99);

    expect(mockClientQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO orders'), [
      'user-1',
      'pickup',
      null,
      12.5,
      0,
      12.5,
      null,
    ]);
  });

  it('rolls back and rejects checkout when the cart is empty', async () => {
    mockClientQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'cart-1' }]))
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([]));

    await expect(createOrderRepository('user-1', { fulfillmentType: 'pickup' }, 0)).rejects.toThrow(
      EmptyOrderCartError,
    );

    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClientQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO orders'),
      expect.anything(),
    );
  });

  it('rolls back the order and cart when an order item insert fails', async () => {
    const databaseError = new Error('item insert failed');
    mockClientQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'cart-1' }]))
      .mockResolvedValueOnce(
        result([
          {
            product_id: 'product-1',
            product_name: 'Hambúrguer',
            unit_price: '12.50',
            quantity: 1,
          },
          {
            product_id: 'product-2',
            product_name: 'Suco',
            unit_price: '5.00',
            quantity: 1,
          },
        ]),
      )
      .mockResolvedValueOnce(result([orderRow]))
      .mockResolvedValueOnce(result([orderItemRow]))
      .mockRejectedValueOnce(databaseError)
      .mockResolvedValueOnce(result([]));

    await expect(
      createOrderRepository(
        'user-1',
        {
          fulfillmentType: 'delivery',
          deliveryAddress: {
            street: 'Rua Exemplo',
            number: '123',
            neighborhood: 'Centro',
            city: 'Maringá',
            state: 'PR',
          },
        },
        4.5,
      ),
    ).rejects.toBe(databaseError);

    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClientQuery).not.toHaveBeenCalledWith('COMMIT');
    expect(mockClientQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM cart_items'),
      expect.anything(),
    );
    expect(mockRelease).toHaveBeenCalledOnce();
  });

  it('translates a user foreign-key violation and preserves its cause', async () => {
    const foreignKeyError = Object.assign(new Error('foreign key violation'), {
      code: '23503',
      constraint: 'orders_user_id_fkey',
    });
    mockClientQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'cart-1' }]))
      .mockResolvedValueOnce(
        result([
          {
            product_id: 'product-1',
            product_name: 'Hambúrguer',
            unit_price: '12.50',
            quantity: 1,
          },
        ]),
      )
      .mockRejectedValueOnce(foreignKeyError)
      .mockResolvedValueOnce(result([]));

    const error = await createOrderRepository('user-1', { fulfillmentType: 'pickup' }, 0).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(OrderUserNotFoundError);
    expect((error as Error).cause).toBe(foreignKeyError);
    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
  });

  it('does not translate a different foreign-key violation', async () => {
    const foreignKeyError = Object.assign(new Error('foreign key violation'), {
      code: '23503',
      constraint: 'order_items_product_id_fkey',
    });
    mockClientQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'cart-1' }]))
      .mockResolvedValueOnce(
        result([
          {
            product_id: 'product-1',
            product_name: 'Hambúrguer',
            unit_price: '12.50',
            quantity: 1,
          },
        ]),
      )
      .mockResolvedValueOnce(result([orderRow]))
      .mockRejectedValueOnce(foreignKeyError)
      .mockResolvedValueOnce(result([]));

    await expect(
      createOrderRepository(
        'user-1',
        {
          fulfillmentType: 'delivery',
          deliveryAddress: {
            street: 'Rua Exemplo',
            number: '123',
            neighborhood: 'Centro',
            city: 'Maringá',
            state: 'PR',
          },
        },
        4.5,
      ),
    ).rejects.toBe(foreignKeyError);

    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClientQuery).not.toHaveBeenCalledWith('COMMIT');
  });
});

describe('getOrdersRepository', () => {
  it('returns only the specified customer orders with their items', async () => {
    mockPoolQuery
      .mockResolvedValueOnce(result([orderRow]))
      .mockResolvedValueOnce(result([orderItemRow]));

    await expect(getOrdersRepository('user-1')).resolves.toMatchObject([
      { id: 'order-1', userId: 'user-1', items: [{ id: 'item-1', subtotal: 25 }] },
    ]);
    expect(mockPoolQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE ($1::uuid IS NULL OR user_id = $1)'),
      ['user-1'],
    );
    expect(mockPoolQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('WHERE order_id = ANY($1::uuid[])'),
      [['order-1']],
    );
  });

  it('lists all orders for an admin when no user filter is applied', async () => {
    mockPoolQuery.mockResolvedValueOnce(result([]));

    await expect(getOrdersRepository(null)).resolves.toEqual([]);
    expect(mockPoolQuery).toHaveBeenCalledOnce();
    expect(mockPoolQuery).toHaveBeenCalledWith(expect.any(String), [null]);
  });
});

describe('getOrderByIdRepository', () => {
  it('returns an order when it belongs to the requested customer', async () => {
    mockPoolQuery
      .mockResolvedValueOnce(result([orderRow]))
      .mockResolvedValueOnce(result([orderItemRow]));

    await expect(getOrderByIdRepository('order-1', 'user-1')).resolves.toMatchObject({
      id: 'order-1',
      items: [{ id: 'item-1', productName: 'Hambúrguer' }],
    });
  });

  it('throws OrderNotFoundError when the order is absent or not owned by the customer', async () => {
    mockPoolQuery.mockResolvedValueOnce(result([]));

    await expect(getOrderByIdRepository('order-1', 'other-user')).rejects.toThrow(
      OrderNotFoundError,
    );
    expect(mockPoolQuery).toHaveBeenCalledOnce();
  });
});

describe('getOrderStatusRepository', () => {
  it('returns the current status', async () => {
    mockPoolQuery.mockResolvedValueOnce(result([{ status: 'pending' as const }]));

    await expect(getOrderStatusRepository('order-1')).resolves.toBe('pending');
    expect(mockPoolQuery).toHaveBeenCalledWith('SELECT status FROM orders WHERE id = $1', [
      'order-1',
    ]);
  });

  it('throws OrderNotFoundError when the order does not exist', async () => {
    mockPoolQuery.mockResolvedValueOnce(result([]));

    await expect(getOrderStatusRepository('missing-order')).rejects.toThrow(OrderNotFoundError);
  });
});

describe('updateOrderStatusRepository', () => {
  it('updates status and returns the order with its items', async () => {
    const confirmedOrder: OrderRow = { ...orderRow, status: 'confirmed' };
    mockPoolQuery
      .mockResolvedValueOnce(result([confirmedOrder]))
      .mockResolvedValueOnce(result([orderItemRow]));

    await expect(
      updateOrderStatusRepository('order-1', 'confirmed', 'pending'),
    ).resolves.toMatchObject({
      id: 'order-1',
      status: 'confirmed',
      items: [{ id: 'item-1' }],
    });
    expect(mockPoolQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE id = $1 AND status = $3'),
      ['order-1', 'confirmed', 'pending'],
    );
  });

  it('throws OrderNotFoundError when the order does not exist', async () => {
    mockPoolQuery.mockResolvedValueOnce(result([])).mockResolvedValueOnce(result([]));

    await expect(
      updateOrderStatusRepository('missing-order', 'confirmed', 'pending'),
    ).rejects.toThrow(OrderNotFoundError);
  });

  it('throws OrderStatusConflictError when the status changed before the update', async () => {
    mockPoolQuery
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ id: 'order-1' }]));

    await expect(updateOrderStatusRepository('order-1', 'confirmed', 'pending')).rejects.toThrow(
      OrderStatusConflictError,
    );
  });
});

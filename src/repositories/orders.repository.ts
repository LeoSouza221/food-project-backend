import { pool } from '../database/pool.js';
import {
  EmptyOrderCartError,
  OrderNotFoundError,
  OrderStatusConflictError,
  OrderUserNotFoundError,
} from '../errors/order.errors.js';
import type {
  CartOrderItemRow,
  CreateOrderInput,
  Order,
  OrderItem,
  OrderItemRow,
  OrderRow,
  OrderStatus,
} from '../types/order.js';

const isOrderUserForeignKeyViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === '23503' &&
  'constraint' in error &&
  error.constraint === 'orders_user_id_fkey';

const toIsoString = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : value;

const toCents = (value: string | number): number => Math.round(Number(value) * 100);

const mapOrderItem = (row: OrderItemRow): OrderItem => ({
  id: row.id,
  productId: row.product_id,
  productName: row.product_name,
  quantity: row.quantity,
  unitPrice: Number(row.unit_price),
  subtotal: Number(row.subtotal),
});

const mapOrder = (row: OrderRow, items: OrderItem[]): Order => ({
  id: row.id,
  userId: row.user_id,
  status: row.status,
  fulfillmentType: row.fulfillment_type,
  deliveryAddress: row.delivery_address,
  subtotal: Number(row.subtotal),
  deliveryFee: Number(row.delivery_fee),
  total: Number(row.total),
  notes: row.notes,
  createdAt: toIsoString(row.created_at),
  updatedAt: toIsoString(row.updated_at),
  items,
});

const getOrderItems = async (orderIds: string[]): Promise<OrderItemRow[]> => {
  if (orderIds.length === 0) {
    return [];
  }

  const { rows } = await pool.query<OrderItemRow>(
    `SELECT id, order_id, product_id, product_name, quantity, unit_price, subtotal
     FROM order_items
     WHERE order_id = ANY($1::uuid[])
     ORDER BY created_at, id`,
    [orderIds],
  );

  return rows;
};

const addItemsToOrders = async (rows: OrderRow[]): Promise<Order[]> => {
  const itemRows = await getOrderItems(rows.map((row) => row.id));
  const itemsByOrderId = new Map<string, OrderItem[]>();

  for (const itemRow of itemRows) {
    const items = itemsByOrderId.get(itemRow.order_id) ?? [];
    items.push(mapOrderItem(itemRow));
    itemsByOrderId.set(itemRow.order_id, items);
  }

  return rows.map((row) => mapOrder(row, itemsByOrderId.get(row.id) ?? []));
};

export const createOrderRepository = async (
  userId: string,
  input: CreateOrderInput,
  deliveryFee: number,
): Promise<Order> => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows: carts } = await client.query<{ id: string }>(
      'SELECT id FROM carts WHERE user_id = $1 FOR UPDATE',
      [userId],
    );
    const cart = carts[0];

    if (!cart) {
      throw new EmptyOrderCartError();
    }

    const { rows: cartItems } = await client.query<CartOrderItemRow>(
      `SELECT ci.product_id, p.name AS product_name, p.price AS unit_price, ci.quantity
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.cart_id = $1
       ORDER BY ci.created_at, ci.id
       FOR UPDATE OF ci, p`,
      [cart.id],
    );

    if (cartItems.length === 0) {
      throw new EmptyOrderCartError();
    }

    const subtotalCents = cartItems.reduce(
      (sum, item) => sum + toCents(item.unit_price) * item.quantity,
      0,
    );
    const feeCents = input.fulfillmentType === 'delivery' ? Math.round(deliveryFee * 100) : 0;
    const subtotal = subtotalCents / 100;
    const appliedDeliveryFee = feeCents / 100;

    const { rows: orderRows } = await client.query<OrderRow>(
      `INSERT INTO orders (
         user_id, fulfillment_type, delivery_address, subtotal, delivery_fee, total, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, user_id, status, fulfillment_type, delivery_address, subtotal,
                 delivery_fee, total, notes, created_at, updated_at`,
      [
        userId,
        input.fulfillmentType,
        input.fulfillmentType === 'delivery' ? (input.deliveryAddress ?? null) : null,
        subtotal,
        appliedDeliveryFee,
        subtotal + appliedDeliveryFee,
        input.notes ?? null,
      ],
    );
    const orderRow = orderRows[0];

    if (!orderRow) {
      throw new Error('It was not possible to save the order.');
    }

    const orderItems: OrderItem[] = [];

    for (const item of cartItems) {
      const itemSubtotalCents = toCents(item.unit_price) * item.quantity;
      const { rows: savedItems } = await client.query<OrderItemRow>(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, order_id, product_id, product_name, quantity, unit_price, subtotal`,
        [
          orderRow.id,
          item.product_id,
          item.product_name,
          item.quantity,
          item.unit_price,
          itemSubtotalCents / 100,
        ],
      );
      const savedItem = savedItems[0];

      if (!savedItem) {
        throw new Error('It was not possible to save an order item.');
      }

      orderItems.push(mapOrderItem(savedItem));
    }

    await client.query('DELETE FROM cart_items WHERE cart_id = $1', [cart.id]);
    await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [cart.id]);
    await client.query('COMMIT');

    return mapOrder(orderRow, orderItems);
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], 'Order transaction and rollback failed.', {
        cause: rollbackError,
      });
    }

    if (isOrderUserForeignKeyViolation(error)) {
      throw new OrderUserNotFoundError({ cause: error });
    }

    throw error;
  } finally {
    client.release();
  }
};

export const getOrdersRepository = async (userId: string | null): Promise<Order[]> => {
  const { rows } = await pool.query<OrderRow>(
    `SELECT id, user_id, status, fulfillment_type, delivery_address, subtotal, delivery_fee,
            total, notes, created_at, updated_at
     FROM orders
     WHERE ($1::uuid IS NULL OR user_id = $1)
     ORDER BY created_at DESC, id DESC`,
    [userId],
  );

  return addItemsToOrders(rows);
};

export const getOrderByIdRepository = async (
  orderId: string,
  userId: string | null,
): Promise<Order> => {
  const { rows } = await pool.query<OrderRow>(
    `SELECT id, user_id, status, fulfillment_type, delivery_address, subtotal, delivery_fee,
            total, notes, created_at, updated_at
     FROM orders
     WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2)`,
    [orderId, userId],
  );
  const orderRow = rows[0];

  if (!orderRow) {
    throw new OrderNotFoundError();
  }

  const itemRows = await getOrderItems([orderId]);

  return mapOrder(orderRow, itemRows.map(mapOrderItem));
};

export const getOrderStatusRepository = async (orderId: string): Promise<OrderStatus> => {
  const { rows } = await pool.query<{ status: OrderStatus }>(
    'SELECT status FROM orders WHERE id = $1',
    [orderId],
  );
  const row = rows[0];

  if (!row) {
    throw new OrderNotFoundError();
  }

  return row.status;
};

export const updateOrderStatusRepository = async (
  orderId: string,
  status: OrderStatus,
  expectedStatus: OrderStatus,
): Promise<Order> => {
  const { rows } = await pool.query<OrderRow>(
    `UPDATE orders
     SET status = $2, updated_at = NOW()
     WHERE id = $1 AND status = $3
     RETURNING id, user_id, status, fulfillment_type, delivery_address, subtotal,
               delivery_fee, total, notes, created_at, updated_at`,
    [orderId, status, expectedStatus],
  );
  const orderRow = rows[0];

  if (!orderRow) {
    const { rows: existingOrders } = await pool.query<{ id: string }>(
      'SELECT id FROM orders WHERE id = $1',
      [orderId],
    );

    if (!existingOrders[0]) {
      throw new OrderNotFoundError();
    }

    throw new OrderStatusConflictError();
  }

  const itemRows = await getOrderItems([orderId]);

  return mapOrder(orderRow, itemRows.map(mapOrderItem));
};

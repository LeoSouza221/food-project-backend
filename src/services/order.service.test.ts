import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config/config.js';
import {
  InvalidOrderDataError,
  InvalidOrderStatusError,
  InvalidOrderStatusTransitionError,
} from '../errors/order.errors.js';
import * as repository from '../repositories/orders.repository.js';
import type { CreateOrderInput, Order } from '../types/order.js';
import {
  createOrder,
  getOrderById,
  getOrders,
  MAX_ORDER_ADDRESS_COMPLEMENT_LENGTH,
  MAX_ORDER_NOTES_LENGTH,
  updateOrderStatus,
  validateCreateOrder,
  validateOrderStatus,
} from './order.service.js';

vi.mock('../repositories/orders.repository.js', () => ({
  createOrderRepository: vi.fn(),
  getOrdersRepository: vi.fn(),
  getOrderByIdRepository: vi.fn(),
  getOrderStatusRepository: vi.fn(),
  updateOrderStatusRepository: vi.fn(),
}));

const validDeliveryInput: CreateOrderInput = {
  fulfillmentType: 'delivery',
  deliveryAddress: {
    street: 'Rua Exemplo',
    number: '123',
    neighborhood: 'Centro',
    city: 'Maringá',
    state: 'PR',
    complement: 'Apartamento 2',
  },
  notes: 'Entregar na portaria',
};

const validPickupInput: CreateOrderInput = {
  fulfillmentType: 'pickup',
  notes: 'Vou retirar no balcão',
};

const order = { id: 'order-1' } as Order;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repository.createOrderRepository).mockResolvedValue(order);
  vi.mocked(repository.getOrdersRepository).mockResolvedValue([order]);
  vi.mocked(repository.getOrderByIdRepository).mockResolvedValue(order);
  vi.mocked(repository.getOrderStatusRepository).mockResolvedValue('pending');
  vi.mocked(repository.updateOrderStatusRepository).mockResolvedValue(order);
});

describe('validateCreateOrder', () => {
  it.each([validDeliveryInput, validPickupInput])('accepts valid order payloads %#', (payload) => {
    expect(validateCreateOrder(payload)).toBe(true);
  });

  it('accepts the maximum notes and complement lengths in Unicode code points', () => {
    const payload: CreateOrderInput = {
      fulfillmentType: 'delivery',
      deliveryAddress: {
        street: 'Rua',
        number: '1',
        neighborhood: 'Centro',
        city: 'Maringá',
        state: 'PR',
        complement: '😀'.repeat(MAX_ORDER_ADDRESS_COMPLEMENT_LENGTH),
      },
      notes: '😀'.repeat(MAX_ORDER_NOTES_LENGTH),
    };

    expect(validateCreateOrder(payload)).toBe(true);
  });

  it.each([
    null,
    [],
    'delivery',
    {},
    { ...validDeliveryInput, extra: true },
    { fulfillmentType: 'other' },
    { fulfillmentType: 'delivery' },
    { fulfillmentType: 'delivery', deliveryAddress: null },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, extra: true },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, street: '' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, street: '   ' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, number: '' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, neighborhood: '' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, city: '' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, state: 'XX' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, state: 'pr' },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: {
        ...validDeliveryInput.deliveryAddress,
        complement: 'x'.repeat(MAX_ORDER_ADDRESS_COMPLEMENT_LENGTH + 1),
      },
    },
    {
      fulfillmentType: 'delivery',
      deliveryAddress: { ...validDeliveryInput.deliveryAddress, complement: null },
    },
    { ...validDeliveryInput, notes: 'x'.repeat(MAX_ORDER_NOTES_LENGTH + 1) },
    { ...validDeliveryInput, notes: null },
    { ...validPickupInput, deliveryAddress: validDeliveryInput.deliveryAddress },
  ])('rejects invalid order payload %j', (payload) => {
    expect(validateCreateOrder(payload)).toBe(false);
  });
});

describe('createOrder', () => {
  it.each([validDeliveryInput, validPickupInput])(
    'creates an order from valid input %#',
    async (input) => {
      await expect(createOrder('user-1', input)).resolves.toEqual(order);
      expect(repository.createOrderRepository).toHaveBeenCalledWith(
        'user-1',
        input,
        config.deliveryFee.fee,
      );
    },
  );

  it('rejects invalid input without calling the repository', () => {
    expect(() => createOrder('user-1', { fulfillmentType: 'delivery' })).toThrow(
      InvalidOrderDataError,
    );
    expect(repository.createOrderRepository).not.toHaveBeenCalled();
  });

  it('propagates repository errors', async () => {
    const error = new Error('database unavailable');
    vi.mocked(repository.createOrderRepository).mockRejectedValueOnce(error);

    await expect(createOrder('user-1', validPickupInput)).rejects.toBe(error);
  });
});

describe('getOrders', () => {
  it('limits customer orders to the authenticated user', async () => {
    await expect(getOrders('user-1', 'customer')).resolves.toEqual([order]);
    expect(repository.getOrdersRepository).toHaveBeenCalledWith('user-1');
  });

  it('returns all orders for an admin', async () => {
    await getOrders('admin-1', 'admin');

    expect(repository.getOrdersRepository).toHaveBeenCalledWith(null);
  });
});

describe('getOrderById', () => {
  it('limits customer order lookup to the authenticated user', async () => {
    await expect(getOrderById('order-1', 'user-1', 'customer')).resolves.toEqual(order);
    expect(repository.getOrderByIdRepository).toHaveBeenCalledWith('order-1', 'user-1');
  });

  it('allows admins to look up any order', async () => {
    await getOrderById('order-1', 'admin-1', 'admin');

    expect(repository.getOrderByIdRepository).toHaveBeenCalledWith('order-1', null);
  });
});

describe('validateOrderStatus', () => {
  it.each([
    { status: 'pending' },
    { status: 'confirmed' },
    { status: 'preparing' },
    { status: 'ready' },
    { status: 'completed' },
    { status: 'cancelled' },
  ])('accepts known status payloads %#', (payload) => {
    expect(validateOrderStatus(payload)).toBe(true);
  });

  it.each([
    null,
    [],
    {},
    { status: '' },
    { status: 'unknown' },
    { status: 1 },
    { status: 'ready', extra: true },
  ])('rejects invalid status payload %j', (payload) => {
    expect(validateOrderStatus(payload)).toBe(false);
  });
});

describe('updateOrderStatus', () => {
  it.each([
    ['pending', 'confirmed'],
    ['pending', 'cancelled'],
    ['confirmed', 'preparing'],
    ['confirmed', 'cancelled'],
    ['preparing', 'ready'],
    ['preparing', 'cancelled'],
    ['ready', 'completed'],
    ['ready', 'cancelled'],
  ] as const)('allows transition from %s to %s', async (currentStatus, nextStatus) => {
    vi.mocked(repository.getOrderStatusRepository).mockResolvedValueOnce(currentStatus);

    await expect(updateOrderStatus('order-1', { status: nextStatus })).resolves.toEqual(order);
    expect(repository.updateOrderStatusRepository).toHaveBeenCalledWith(
      'order-1',
      nextStatus,
      currentStatus,
    );
  });

  it.each([
    ['pending', 'preparing'],
    ['pending', 'completed'],
    ['confirmed', 'ready'],
    ['preparing', 'completed'],
    ['ready', 'confirmed'],
    ['completed', 'cancelled'],
    ['cancelled', 'pending'],
    ['cancelled', 'confirmed'],
  ] as const)('rejects transition from %s to %s', async (currentStatus, nextStatus) => {
    vi.mocked(repository.getOrderStatusRepository).mockResolvedValueOnce(currentStatus);

    await expect(updateOrderStatus('order-1', { status: nextStatus })).rejects.toThrow(
      InvalidOrderStatusTransitionError,
    );
    expect(repository.updateOrderStatusRepository).not.toHaveBeenCalled();
  });

  it('loads the existing order status before validating a transition', async () => {
    await updateOrderStatus('order-1', { status: 'confirmed' });

    expect(repository.getOrderStatusRepository).toHaveBeenCalledWith('order-1');
  });

  it('rejects invalid status payloads without calling the repository', async () => {
    await expect(updateOrderStatus('order-1', { status: 'unknown' })).rejects.toThrow(
      InvalidOrderStatusError,
    );
    expect(repository.updateOrderStatusRepository).not.toHaveBeenCalled();
  });

  it('propagates repository errors', async () => {
    const error = new Error('order not found');
    vi.mocked(repository.updateOrderStatusRepository).mockRejectedValueOnce(error);

    await expect(updateOrderStatus('order-1', { status: 'confirmed' })).rejects.toBe(error);
  });
});

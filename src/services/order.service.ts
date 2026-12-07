import { config } from '../config/config.js';
import { BRAZILIAN_STATES, type UserRole } from '../types/user.js';
import {
  ORDER_STATUSES,
  type CreateOrderInput,
  type Order,
  type OrderStatus,
} from '../types/order.js';
import {
  InvalidOrderDataError,
  InvalidOrderStatusError,
  InvalidOrderStatusTransitionError,
} from '../errors/order.errors.js';
import {
  createOrderRepository,
  getOrderByIdRepository,
  getOrdersRepository,
  getOrderStatusRepository,
  updateOrderStatusRepository,
} from '../repositories/orders.repository.js';

export const MAX_ORDER_NOTES_LENGTH = 1000;
export const MAX_ORDER_ADDRESS_COMPLEMENT_LENGTH = 100;

const allowedOrderStatusTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOnlyKeys = (value: Record<string, unknown>, allowedKeys: string[]): boolean =>
  Object.keys(value).every((key) => allowedKeys.includes(key));

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isValidOrderAddress = (value: unknown): boolean => {
  if (
    !isPlainObject(value) ||
    !hasOnlyKeys(value, ['street', 'number', 'neighborhood', 'city', 'state', 'complement'])
  ) {
    return false;
  }

  const isValidState =
    typeof value.state === 'string' &&
    (BRAZILIAN_STATES as readonly string[]).includes(value.state);
  const isValidComplement =
    value.complement === undefined ||
    (typeof value.complement === 'string' &&
      Array.from(value.complement).length <= MAX_ORDER_ADDRESS_COMPLEMENT_LENGTH);

  return (
    isNonEmptyString(value.street) &&
    isNonEmptyString(value.number) &&
    isNonEmptyString(value.neighborhood) &&
    isNonEmptyString(value.city) &&
    isValidState &&
    isValidComplement
  );
};

const isValidNotes = (value: unknown): boolean =>
  value === undefined ||
  (typeof value === 'string' && Array.from(value).length <= MAX_ORDER_NOTES_LENGTH);

export const validateCreateOrder = (payload: unknown): payload is CreateOrderInput => {
  if (
    !isPlainObject(payload) ||
    !hasOnlyKeys(payload, ['fulfillmentType', 'deliveryAddress', 'notes'])
  ) {
    return false;
  }

  if (!isValidNotes(payload.notes)) {
    return false;
  }

  if (payload.fulfillmentType === 'delivery') {
    return isValidOrderAddress(payload.deliveryAddress);
  }

  return payload.fulfillmentType === 'pickup' && payload.deliveryAddress === undefined;
};

export const validateOrderStatus = (payload: unknown): payload is { status: OrderStatus } =>
  isPlainObject(payload) &&
  hasOnlyKeys(payload, ['status']) &&
  typeof payload.status === 'string' &&
  (ORDER_STATUSES as readonly string[]).includes(payload.status);

export const createOrder = (userId: string, payload: unknown): Promise<Order> => {
  if (!validateCreateOrder(payload)) {
    throw new InvalidOrderDataError();
  }

  return createOrderRepository(userId, payload, config.deliveryFee.fee);
};

export const getOrders = (userId: string, role: UserRole): Promise<Order[]> =>
  getOrdersRepository(role === 'admin' ? null : userId);

export const getOrderById = (orderId: string, userId: string, role: UserRole): Promise<Order> =>
  getOrderByIdRepository(orderId, role === 'admin' ? null : userId);

export const updateOrderStatus = async (orderId: string, payload: unknown): Promise<Order> => {
  if (!validateOrderStatus(payload)) {
    throw new InvalidOrderStatusError();
  }

  const currentStatus = await getOrderStatusRepository(orderId);

  if (!allowedOrderStatusTransitions[currentStatus].includes(payload.status)) {
    throw new InvalidOrderStatusTransitionError();
  }

  return updateOrderStatusRepository(orderId, payload.status, currentStatus);
};

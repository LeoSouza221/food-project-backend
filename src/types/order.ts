import type { BrazilianState } from './user.js';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'completed',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_FULFILLMENT_TYPES = ['delivery', 'pickup'] as const;

export type OrderFulfillmentType = (typeof ORDER_FULFILLMENT_TYPES)[number];

export type OrderAddress = {
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: BrazilianState;
  complement?: string;
};

export type CreateOrderInput =
  | {
      fulfillmentType: 'delivery';
      deliveryAddress: OrderAddress;
      notes?: string;
    }
  | {
      fulfillmentType: 'pickup';
      deliveryAddress?: never;
      notes?: string;
    };

export type OrderItem = {
  id: string;
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

export type Order = {
  id: string;
  userId: string;
  status: OrderStatus;
  fulfillmentType: OrderFulfillmentType;
  deliveryAddress: OrderAddress | null;
  subtotal: number;
  deliveryFee: number;
  total: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
};

export type OrderRow = {
  id: string;
  user_id: string;
  status: OrderStatus;
  fulfillment_type: OrderFulfillmentType;
  delivery_address: OrderAddress | null;
  subtotal: string;
  delivery_fee: string;
  total: string;
  notes: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

export type OrderItemRow = {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: string;
  subtotal: string;
};

export type CartOrderItemRow = {
  product_id: string;
  product_name: string;
  unit_price: string;
  quantity: number;
};

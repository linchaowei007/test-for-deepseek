import Taro from '@tarojs/taro';
import type { PricingMode } from '@supermarket/shared';

export interface CartItem {
  skuId: string;
  productName: string;
  skuName: string;
  productImageUrl?: string;
  unitPriceCents: number;
  quantity: number;
  pricingMode?: PricingMode;
  estimatedWeightGrams?: number;
}

const CART_KEY = 'supermarket_cart';

function isCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const item = value as Partial<CartItem>;
  return (
    typeof item.skuId === 'string' &&
    typeof item.productName === 'string' &&
    typeof item.skuName === 'string' &&
    typeof item.unitPriceCents === 'number' &&
    typeof item.quantity === 'number' &&
    item.quantity > 0 &&
    (item.pricingMode === undefined ||
      item.pricingMode === 'PIECE' ||
      item.pricingMode === 'WEIGHT') &&
    (item.productImageUrl === undefined || typeof item.productImageUrl === 'string') &&
    (item.estimatedWeightGrams === undefined ||
      (typeof item.estimatedWeightGrams === 'number' && item.estimatedWeightGrams > 0))
  );
}

export function getCart(): CartItem[] {
  try {
    const raw = Taro.getStorageSync(CART_KEY);
    return Array.isArray(raw) ? raw.filter(isCartItem) : [];
  } catch {
    return [];
  }
}

function saveCart(items: CartItem[]): void {
  Taro.setStorageSync(CART_KEY, items);
}

export function addToCart(item: Omit<CartItem, 'quantity'>, quantity: number): CartItem[] {
  const items = getCart();
  const existing = items.find((entry) => entry.skuId === item.skuId);
  const isWeight = item.pricingMode === 'WEIGHT';
  if (existing) {
    existing.quantity = isWeight ? 1 : Math.min(999, existing.quantity + quantity);
    existing.productName = item.productName;
    existing.skuName = item.skuName;
    existing.productImageUrl = item.productImageUrl;
    existing.unitPriceCents = item.unitPriceCents;
    existing.pricingMode = item.pricingMode;
    existing.estimatedWeightGrams = isWeight ? item.estimatedWeightGrams : undefined;
  } else {
    items.push({
      ...item,
      quantity: isWeight ? 1 : Math.min(999, quantity),
      pricingMode: item.pricingMode ?? 'PIECE',
    });
  }
  saveCart(items);
  return items;
}

export function updateCartQuantity(skuId: string, quantity: number): CartItem[] {
  const items = getCart();
  const next = items
    .map((item) =>
      item.skuId === skuId && item.pricingMode !== 'WEIGHT'
        ? { ...item, quantity: Math.min(999, quantity) }
        : item,
    )
    .filter((item) => item.quantity > 0);
  saveCart(next);
  return next;
}

export function removeCartItem(skuId: string): CartItem[] {
  const items = getCart().filter((item) => item.skuId !== skuId);
  saveCart(items);
  return items;
}

export function clearCart(): void {
  saveCart([]);
}

export function getCartCount(): number {
  return getCart().reduce((sum, item) => sum + item.quantity, 0);
}

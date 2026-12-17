import Taro from '@tarojs/taro';

export interface CartItem {
  skuId: string;
  productName: string;
  skuName: string;
  unitPriceCents: number;
  quantity: number;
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
    item.quantity > 0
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
  if (existing) {
    existing.quantity = Math.min(999, existing.quantity + quantity);
    existing.productName = item.productName;
    existing.skuName = item.skuName;
    existing.unitPriceCents = item.unitPriceCents;
  } else {
    items.push({ ...item, quantity: Math.min(999, quantity) });
  }
  saveCart(items);
  return items;
}

export function updateCartQuantity(skuId: string, quantity: number): CartItem[] {
  const items = getCart();
  const next = items
    .map((item) => (item.skuId === skuId ? { ...item, quantity: Math.min(999, quantity) } : item))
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

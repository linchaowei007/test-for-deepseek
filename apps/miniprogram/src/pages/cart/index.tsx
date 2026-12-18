import { Image, Text, View } from '@tarojs/components';
import Taro, { useDidShow } from '@tarojs/taro';
import { useRef, useState } from 'react';
import { calculateWeightPriceCents, formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import { getDefaultStoreId, quoteCart } from '../../api/shop';
import type { QuoteResponse } from '../../api/types';
import {
  getCart,
  removeCartItem,
  updateCartQuantity,
  type CartItem,
} from '../../cart';
import './index.scss';

interface DisplayLine {
  skuId: string;
  productName: string;
  skuName: string;
  productImageUrl: string | null;
  unitPriceCents: number;
  pricingMode: 'PIECE' | 'WEIGHT';
  estimatedWeightGrams: number | null;
  quantity: number;
  subtotalCents: number;
}

function toQuoteItem(item: CartItem): {
  skuId: string;
  quantity: number;
  estimatedWeightGrams?: number;
} {
  return item.pricingMode === 'WEIGHT' && item.estimatedWeightGrams
    ? {
        skuId: item.skuId,
        quantity: 1,
        estimatedWeightGrams: item.estimatedWeightGrams,
      }
    : { skuId: item.skuId, quantity: item.quantity };
}

export default function CartPage() {
  const [items, setItems] = useState<CartItem[]>([]);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestSeq = useRef(0);

  async function refreshQuote(cartItems: CartItem[]): Promise<void> {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    if (cartItems.length === 0) {
      setQuote(null);
      setError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const storeId = await getDefaultStoreId();
      const result = await quoteCart(storeId, cartItems.map(toQuoteItem));
      if (requestSeq.current === seq) {
        setQuote(result);
      }
    } catch (err) {
      if (requestSeq.current === seq) {
        setQuote(null);
        setError(getErrorMessage(err, '获取报价失败'));
      }
    } finally {
      if (requestSeq.current === seq) {
        setLoading(false);
      }
    }
  }

  function load(): void {
    const cartItems = getCart();
    setItems(cartItems);
    void refreshQuote(cartItems);
  }

  useDidShow(load);

  function changeQuantity(skuId: string, nextQuantity: number): void {
    const next = updateCartQuantity(skuId, nextQuantity);
    setItems(next);
    void refreshQuote(next);
  }

  function removeItem(skuId: string): void {
    const next = removeCartItem(skuId);
    setItems(next);
    void refreshQuote(next);
  }

  const lines: DisplayLine[] =
    quote?.lines ??
    items.map((item) => {
      const pricingMode = item.pricingMode ?? 'PIECE';
      const estimatedWeightGrams =
        pricingMode === 'WEIGHT' ? (item.estimatedWeightGrams ?? 500) : null;
      return {
        skuId: item.skuId,
        productName: item.productName,
        skuName: item.skuName,
        productImageUrl: item.productImageUrl ?? null,
        unitPriceCents: item.unitPriceCents,
        pricingMode,
        estimatedWeightGrams,
        quantity: item.quantity,
        subtotalCents:
          pricingMode === 'WEIGHT'
            ? calculateWeightPriceCents(item.unitPriceCents, estimatedWeightGrams ?? 500)
            : item.unitPriceCents * item.quantity,
      };
    });

  const localTotal = lines.reduce((sum, line) => sum + line.subtotalCents, 0);
  const totalCents = quote?.totalCents ?? localTotal;
  const canCheckout = Boolean(quote && quote.lines.length > 0 && !error && !loading);

  return (
    <View className='page'>
      <View className='row-between' style={{ marginBottom: '20rpx' }}>
        <Text className='title'>购物车</Text>
        <Text
          className='muted'
          onClick={() => void Taro.reLaunch({ url: '/pages/index/index' })}
        >
          继续逛逛
        </Text>
      </View>

      {error ? (
        <View className='error'>
          <View>{error}</View>
          <View className='muted' style={{ marginTop: '8rpx', color: '#b42318' }}>
            可移除失效商品后重试
          </View>
        </View>
      ) : null}

      {items.length === 0 ? (
        <View className='card empty'>
          <View>购物车还是空的</View>
          <View
            className='btn'
            style={{ marginTop: '32rpx' }}
            onClick={() => void Taro.reLaunch({ url: '/pages/index/index' })}
          >
            <Text>去逛逛</Text>
          </View>
        </View>
      ) : (
        <>
          {lines.map((line) => (
            <View key={line.skuId} className='card cart-item'>
              <View className='cart-item__main'>
                {line.productImageUrl ? (
                  <Image
                    className='cart-item__thumb'
                    src={resolveAssetUrl(line.productImageUrl)}
                    mode='aspectFill'
                  />
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View className='subtitle'>{line.productName}</View>
                  <View className='muted'>{line.skuName}</View>
                </View>
                <Text
                  className='muted cart-item__remove'
                  onClick={() => removeItem(line.skuId)}
                >
                  移除
                </Text>
              </View>
              <View className='row-between' style={{ marginTop: '20rpx' }}>
                <View className='price'>
                  {formatPrice(line.unitPriceCents)}
                  {line.pricingMode === 'WEIGHT' ? (
                    <Text className='muted'>/500g</Text>
                  ) : null}
                </View>
                {line.pricingMode === 'WEIGHT' ? (
                  <Text className='muted'>约 {line.estimatedWeightGrams}g</Text>
                ) : (
                  <View className='quantity'>
                    <View
                      className='quantity__btn'
                      onClick={() => changeQuantity(line.skuId, line.quantity - 1)}
                    >
                      <Text>-</Text>
                    </View>
                    <Text className='quantity__value'>{line.quantity}</Text>
                    <View
                      className='quantity__btn'
                      onClick={() => changeQuantity(line.skuId, line.quantity + 1)}
                    >
                      <Text>+</Text>
                    </View>
                  </View>
                )}
              </View>
              <View className='row-between' style={{ marginTop: '12rpx' }}>
                <Text className='muted'>小计</Text>
                <Text className='subtitle'>{formatPrice(line.subtotalCents)}</Text>
              </View>
            </View>
          ))}

          <View className='bottom-bar'>
            <View>
              <View className='muted'>服务端计价合计</View>
              <View className='price' style={{ fontSize: '38rpx' }}>
                {formatPrice(totalCents)}
              </View>
            </View>
            <View
              className={`btn ${canCheckout ? '' : 'btn--disabled'}`}
              style={{ flex: 1, maxWidth: '340rpx' }}
              onClick={() => {
                if (canCheckout) {
                  void Taro.navigateTo({ url: '/pages/checkout/index' });
                }
              }}
            >
              <Text>{loading ? '计价中...' : '去结算'}</Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

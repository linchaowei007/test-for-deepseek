import { Input, Text, Textarea, View } from '@tarojs/components';
import Taro, { useLoad } from '@tarojs/taro';
import { useRef, useState } from 'react';
import { formatPrice } from '@supermarket/shared';
import { getErrorMessage } from '../../api/http';
import { createOrder, getDefaultStore, mockPay, quoteCart } from '../../api/shop';
import type { QuoteResponse, StoreInfo } from '../../api/types';
import { clearCart, getCart, type CartItem } from '../../cart';
import './index.scss';

function newIdempotencyKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function CheckoutPage() {
  const [store, setStore] = useState<StoreInfo | null>(null);
  const [items, setItems] = useState<CartItem[]>([]);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [detail, setDetail] = useState('');
  const [remark, setRemark] = useState('');
  const idempotencyKey = useRef('');

  async function load(): Promise<void> {
    const cartItems = getCart();
    setItems(cartItems);
    if (cartItems.length === 0) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const storeInfo = await getDefaultStore();
      setStore(storeInfo);
      const result = await quoteCart(
        storeInfo.id,
        cartItems.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
      );
      setQuote(result);
    } catch (err) {
      setError(getErrorMessage(err, '获取订单报价失败'));
    } finally {
      setLoading(false);
    }
  }

  useLoad(() => {
    void load();
  });

  async function submitOrder(): Promise<void> {
    if (submitting || !store || !quote || items.length === 0) {
      return;
    }
    const trimmedName = receiverName.trim();
    const trimmedPhone = receiverPhone.trim();
    const trimmedDetail = detail.trim();
    if (!trimmedName) {
      void Taro.showToast({ title: '请填写收货人', icon: 'none' });
      return;
    }
    if (!/^1\d{10}$/.test(trimmedPhone)) {
      void Taro.showToast({ title: '请填写正确的手机号', icon: 'none' });
      return;
    }
    if (!trimmedDetail) {
      void Taro.showToast({ title: '请填写收货地址', icon: 'none' });
      return;
    }

    setSubmitting(true);
    try {
      const key = idempotencyKey.current || newIdempotencyKey();
      idempotencyKey.current = key;
      const order = await createOrder(
        {
          storeId: store.id,
          items: items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
          address: {
            receiverName: trimmedName,
            receiverPhone: trimmedPhone,
            detail: trimmedDetail,
            latitude: store.latitude,
            longitude: store.longitude,
          },
          remark: remark.trim() || undefined,
        },
        key,
      );
      idempotencyKey.current = '';
      clearCart();

      try {
        const modal = await Taro.showModal({
          title: '订单已创建',
          content: `应付 ${formatPrice(order.totalCents)}，是否立即模拟支付？`,
          confirmText: '模拟支付',
          cancelText: '稍后支付',
        });
        if (modal.confirm) {
          try {
            await mockPay(order.id);
            await Taro.showToast({ title: '支付成功', icon: 'success' });
          } catch (payError) {
            await Taro.showModal({
              title: '支付失败',
              content: getErrorMessage(payError, '支付失败，可在订单详情重试'),
              showCancel: false,
            });
          }
        }
      } catch {
        // ignore modal errors and still open order detail
      }

      await Taro.redirectTo({
        url: `/pages/order-detail/index?id=${encodeURIComponent(order.id)}`,
      });
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '提交订单失败'), icon: 'none' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View className='page'>
      {loading ? <View className='empty'>加载中...</View> : null}

      {!loading && items.length === 0 ? (
        <View className='card empty'>
          <View>购物车为空，无法下单</View>
          <View
            className='btn'
            style={{ marginTop: '32rpx' }}
            onClick={() => void Taro.reLaunch({ url: '/pages/index/index' })}
          >
            <Text>去逛逛</Text>
          </View>
        </View>
      ) : null}

      {!loading && items.length > 0 ? (
        <>
          {error ? (
            <View className='error'>
              <View>{error}</View>
              <View
                className='btn btn--small btn--ghost'
                style={{ marginTop: '16rpx' }}
                onClick={() => void Taro.redirectTo({ url: '/pages/cart/index' })}
              >
                <Text>返回购物车</Text>
              </View>
            </View>
          ) : null}

          <View className='card'>
            <View className='title' style={{ marginBottom: '20rpx' }}>
              收货信息
            </View>
            <View className='field'>
              <View className='field__label'>收货人</View>
              <Input
                className='input'
                value={receiverName}
                maxlength={50}
                placeholder='请输入收货人姓名'
                onInput={(event) => setReceiverName(event.detail.value)}
              />
            </View>
            <View className='field'>
              <View className='field__label'>手机号</View>
              <Input
                className='input'
                type='number'
                value={receiverPhone}
                maxlength={11}
                placeholder='请输入 11 位手机号'
                onInput={(event) => setReceiverPhone(event.detail.value)}
              />
            </View>
            <View className='field'>
              <View className='field__label'>详细地址</View>
              <Input
                className='input'
                value={detail}
                maxlength={200}
                placeholder='例如：演示路 2 号 1 单元 101'
                onInput={(event) => setDetail(event.detail.value)}
              />
            </View>
            <View className='field'>
              <View className='field__label'>备注（可选）</View>
              <Textarea
                className='textarea'
                value={remark}
                maxlength={200}
                placeholder='如：放门口、不要塑料袋'
                onInput={(event) => setRemark(event.detail.value)}
              />
            </View>
            {store ? (
              <View className='muted'>
                演示环境默认使用门店坐标（{store.latitude}, {store.longitude}）作为配送位置，确保在{' '}
                {store.deliveryRadiusKm} km 配送范围内。
              </View>
            ) : null}
          </View>

          {quote ? (
            <View className='card'>
              <View className='title' style={{ marginBottom: '12rpx' }}>
                商品清单（服务端计价）
              </View>
              {quote.lines.map((line) => (
                <View key={line.skuId} className='checkout-line'>
                  <View style={{ flex: 1 }}>
                    <View className='subtitle'>{line.productName}</View>
                    <View className='muted'>
                      {line.skuName} × {line.quantity}
                    </View>
                  </View>
                  <View>
                    <View className='subtitle'>{formatPrice(line.subtotalCents)}</View>
                    <View className='muted'>{formatPrice(line.unitPriceCents)}/件</View>
                  </View>
                </View>
              ))}
              <View className='divider' />
              <View className='row-between'>
                <Text className='subtitle'>合计</Text>
                <Text className='price' style={{ fontSize: '36rpx' }}>
                  {formatPrice(quote.totalCents)}
                </Text>
              </View>
            </View>
          ) : null}

          <View className='bottom-bar'>
            <View>
              <View className='muted'>应付金额</View>
              <View className='price' style={{ fontSize: '38rpx' }}>
                {quote ? formatPrice(quote.totalCents) : '-'}
              </View>
            </View>
            <View
              className={`btn ${!quote || submitting ? 'btn--disabled' : ''}`}
              style={{ flex: 1, maxWidth: '380rpx' }}
              onClick={() => void submitOrder()}
            >
              <Text>{submitting ? '提交中...' : '提交订单并模拟支付'}</Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

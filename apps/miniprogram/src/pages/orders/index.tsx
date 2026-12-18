import { Image, Text, View } from '@tarojs/components';
import Taro, { useDidShow } from '@tarojs/taro';
import { useState } from 'react';
import { formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import { cancelOrder, listOrders, mockPay } from '../../api/shop';
import type { OrderSummary } from '../../api/types';
import { formatDateTime, orderStatusLabel } from '../../utils/format';
import './index.scss';

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actingId, setActingId] = useState('');

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      setOrders(await listOrders());
    } catch (err) {
      setError(getErrorMessage(err, '加载订单失败'));
    } finally {
      setLoading(false);
    }
  }

  useDidShow(() => {
    void load();
  });

  async function payOrder(order: OrderSummary): Promise<void> {
    if (actingId) {
      return;
    }
    setActingId(order.id);
    try {
      await mockPay(order.id);
      await Taro.showToast({ title: '支付成功', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '支付失败'), icon: 'none' });
    } finally {
      setActingId('');
    }
  }

  async function cancel(order: OrderSummary): Promise<void> {
    if (actingId) {
      return;
    }
    const modal = await Taro.showModal({
      title: '取消订单',
      content: '确认取消该订单吗？预占库存和优惠券将自动释放。',
      confirmText: '确认取消',
      cancelText: '再想想',
    });
    if (!modal.confirm) {
      return;
    }
    setActingId(order.id);
    try {
      await cancelOrder(order.id);
      await Taro.showToast({ title: '订单已取消', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '取消失败'), icon: 'none' });
    } finally {
      setActingId('');
    }
  }

  return (
    <View className='page'>
      <View className='row-between' style={{ marginBottom: '20rpx' }}>
        <Text className='title'>我的订单</Text>
        <Text
          className='muted'
          onClick={() => void Taro.reLaunch({ url: '/pages/index/index' })}
        >
          继续购物
        </Text>
      </View>

      {error ? (
        <View className='error'>
          <View>{error}</View>
          <View
            className='btn btn--small btn--ghost'
            style={{ marginTop: '16rpx' }}
            onClick={() => void load()}
          >
            <Text>重试</Text>
          </View>
        </View>
      ) : null}

      {loading && orders.length === 0 ? <View className='empty'>加载中...</View> : null}

      {!loading && orders.length === 0 && !error ? (
        <View className='card empty'>暂无订单</View>
      ) : null}

      {orders.map((order) => {
        const pending = order.status === 'PENDING_PAYMENT';
        return (
          <View key={order.id} className='card order-card'>
            <View className='row-between'>
              <Text className='muted'>{order.orderNo}</Text>
              <Text className={`tag ${pending ? 'tag--warn' : ''}`}>
                {orderStatusLabel(order.status)}
              </Text>
            </View>
            <View className='divider' />
            {order.items.map((item, index) => (
              <View key={item.id ?? `${item.productName}-${index}`} className='order-item'>
                {item.productImageUrl ? (
                  <Image
                    className='order-item__thumb'
                    src={resolveAssetUrl(item.productImageUrl)}
                    mode='aspectFill'
                  />
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View className='subtitle'>{item.productName}</View>
                  <View className='muted'>
                    {item.pricingMode === 'WEIGHT'
                      ? `约 ${item.estimatedWeightGrams}g`
                      : `${item.skuName} × ${item.quantity}`}
                  </View>
                </View>
                <View className='subtitle'>{formatPrice(item.subtotalCents)}</View>
              </View>
            ))}
            <View className='divider' />
            {order.couponTitle && order.discountCents > 0 ? (
              <View className='row-between' style={{ marginBottom: '8rpx' }}>
                <Text className='muted'>{order.couponTitle}</Text>
                <Text className='muted'>-{formatPrice(order.discountCents)}</Text>
              </View>
            ) : null}
            <View className='row-between'>
              <Text className='muted'>{formatDateTime(order.createdAt)}</Text>
              <Text className='price'>
                {formatPrice(order.totalCents - order.discountCents)}
              </Text>
            </View>
            {pending ? (
              <View className='muted'>支付截止：{formatDateTime(order.payExpireAt)}</View>
            ) : null}
            <View className='btn-row'>
              {pending ? (
                <>
                  <View
                    className={`btn btn--small ${actingId ? 'btn--disabled' : ''}`}
                    onClick={() => void payOrder(order)}
                  >
                    <Text>{actingId === order.id ? '处理中...' : '模拟支付'}</Text>
                  </View>
                  <View
                    className={`btn btn--small btn--danger ${actingId ? 'btn--disabled' : ''}`}
                    onClick={() => void cancel(order)}
                  >
                    <Text>取消订单</Text>
                  </View>
                </>
              ) : null}
              <View
                className='btn btn--small btn--ghost'
                onClick={() =>
                  void Taro.navigateTo({
                    url: `/pages/order-detail/index?id=${encodeURIComponent(order.id)}`,
                  })
                }
              >
                <Text>查看详情</Text>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

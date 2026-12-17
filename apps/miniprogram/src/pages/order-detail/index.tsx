import { Text, View } from '@tarojs/components';
import Taro, { useLoad, useRouter } from '@tarojs/taro';
import { useState } from 'react';
import { formatPrice } from '@supermarket/shared';
import { getErrorMessage } from '../../api/http';
import { cancelOrder, getOrder, mockPay } from '../../api/shop';
import type { OrderDetail } from '../../api/types';
import { formatDateTime, orderStatusLabel } from '../../utils/format';
import './index.scss';

export default function OrderDetailPage() {
  const router = useRouter();
  const orderId = router.params.id ?? '';
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [acting, setActing] = useState(false);

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      setOrder(await getOrder(orderId));
    } catch (err) {
      setError(getErrorMessage(err, '加载订单详情失败'));
    } finally {
      setLoading(false);
    }
  }

  useLoad(() => {
    void load();
  });

  async function pay(): Promise<void> {
    if (!order || acting) {
      return;
    }
    setActing(true);
    try {
      await mockPay(order.id);
      await Taro.showToast({ title: '支付成功', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '支付失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  async function cancel(): Promise<void> {
    if (!order || acting) {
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
    setActing(true);
    try {
      await cancelOrder(order.id);
      await Taro.showToast({ title: '订单已取消', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '取消失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  const pending = order?.status === 'PENDING_PAYMENT';

  return (
    <View className='page'>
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
      {loading && !order ? <View className='empty'>加载中...</View> : null}

      {order ? (
        <>
          <View className='card'>
            <View className='row-between'>
              <Text className='title'>{orderStatusLabel(order.status)}</Text>
              <Text className='price' style={{ fontSize: '36rpx' }}>
                {formatPrice(order.totalCents - order.discountCents)}
              </Text>
            </View>
            <View className='divider' />
            <View className='muted'>订单号：{order.orderNo}</View>
            <View className='muted'>下单时间：{formatDateTime(order.createdAt)}</View>
            {order.paidAt ? (
              <View className='muted'>支付时间：{formatDateTime(order.paidAt)}</View>
            ) : null}
            {order.cancelledAt ? (
              <View className='muted'>取消时间：{formatDateTime(order.cancelledAt)}</View>
            ) : null}
            {pending ? (
              <View className='btn-row'>
                <View
                  className={`btn btn--small ${acting ? 'btn--disabled' : ''}`}
                  onClick={() => void pay()}
                >
                  <Text>模拟支付</Text>
                </View>
                <View
                  className={`btn btn--small btn--danger ${acting ? 'btn--disabled' : ''}`}
                  onClick={() => void cancel()}
                >
                  <Text>取消订单</Text>
                </View>
              </View>
            ) : null}
          </View>

          <View className='card'>
            <View className='subtitle' style={{ marginBottom: '12rpx' }}>
              收货信息
            </View>
            <View className='detail-line'>
              <Text className='muted'>收货人</Text>
              <Text>
                {order.receiverName} / {order.receiverPhone}
              </Text>
            </View>
            <View className='detail-line'>
              <Text className='muted'>地址</Text>
              <Text style={{ flex: 1, textAlign: 'right' }}>{order.addressDetail}</Text>
            </View>
            {order.remark ? (
              <View className='detail-line'>
                <Text className='muted'>备注</Text>
                <Text style={{ flex: 1, textAlign: 'right' }}>{order.remark}</Text>
              </View>
            ) : null}
          </View>

          <View className='card'>
            <View className='subtitle' style={{ marginBottom: '12rpx' }}>
              商品明细
            </View>
            {order.items.map((item, index) => (
              <View key={item.id ?? `${item.productName}-${index}`} className='detail-line'>
                <View style={{ flex: 1 }}>
                  <View>{item.productName}</View>
                  <View className='muted'>
                    {item.skuName} × {item.quantity}
                  </View>
                </View>
                <Text>{formatPrice(item.subtotalCents)}</Text>
              </View>
            ))}
            <View className='divider' />
            <View className='row-between'>
              <Text className='muted'>商品合计</Text>
              <Text>{formatPrice(order.totalCents)}</Text>
            </View>
            {order.discountCents > 0 ? (
              <View className='row-between' style={{ marginTop: '12rpx' }}>
                <Text className='muted'>
                  优惠券{order.couponTitle ? `（${order.couponTitle}）` : ''}
                </Text>
                <Text style={{ color: '#d9382f' }}>-{formatPrice(order.discountCents)}</Text>
              </View>
            ) : null}
            <View className='divider' />
            <View className='row-between'>
              <Text className='subtitle'>实付金额</Text>
              <Text className='price'>
                {formatPrice(order.totalCents - order.discountCents)}
              </Text>
            </View>
          </View>

          <View className='card'>
            <View className='subtitle' style={{ marginBottom: '12rpx' }}>
              订单进度
            </View>
            {order.statusLogs.map((log) => (
              <View key={log.id} className='status-log'>
                <View className='status-log__dot' />
                <View style={{ flex: 1 }}>
                  <View>
                    {log.fromStatus
                      ? `${orderStatusLabel(log.fromStatus)} → ${orderStatusLabel(log.toStatus)}`
                      : orderStatusLabel(log.toStatus)}
                  </View>
                  {log.remark ? <View className='muted'>{log.remark}</View> : null}
                  <View className='muted'>{formatDateTime(log.createdAt)}</View>
                </View>
              </View>
            ))}
          </View>

          {order.payments.length > 0 ? (
            <View className='card'>
              <View className='subtitle' style={{ marginBottom: '12rpx' }}>
                支付记录
              </View>
              {order.payments.map((payment) => (
                <View key={payment.id} className='detail-line'>
                  <View style={{ flex: 1 }}>
                    <View>{payment.transactionId}</View>
                    <View className='muted'>{formatDateTime(payment.createdAt)}</View>
                  </View>
                  <Text className='price'>{formatPrice(payment.amountCents)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View className='btn-row' style={{ justifyContent: 'center', marginTop: '32rpx' }}>
            <View
              className='btn btn--small btn--ghost'
              onClick={() => void Taro.redirectTo({ url: '/pages/orders/index' })}
            >
              <Text>全部订单</Text>
            </View>
            <View
              className='btn btn--small btn--ghost'
              onClick={() => void Taro.reLaunch({ url: '/pages/index/index' })}
            >
              <Text>继续购物</Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

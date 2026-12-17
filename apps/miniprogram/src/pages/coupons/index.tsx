import { Text, View } from '@tarojs/components';
import Taro, { useDidShow } from '@tarojs/taro';
import { useState } from 'react';
import { formatPrice } from '@supermarket/shared';
import { getErrorMessage } from '../../api/http';
import { claimCoupon, listAvailableCoupons, listMyCoupons } from '../../api/shop';
import type { AvailableCoupon, MyCoupon } from '../../api/types';
import { formatDateTime } from '../../utils/format';
import './index.scss';

type CouponTab = 'available' | 'mine';

function myCouponStatusLabel(coupon: MyCoupon): string {
  if (coupon.status === 'USED') {
    return '已使用';
  }
  if (coupon.status === 'LOCKED') {
    return '使用中';
  }
  if (coupon.expired) {
    return '已过期';
  }
  if (coupon.notStarted) {
    return '未生效';
  }
  return '可使用';
}

export default function CouponsPage() {
  const [tab, setTab] = useState<CouponTab>('available');
  const [available, setAvailable] = useState<AvailableCoupon[]>([]);
  const [mine, setMine] = useState<MyCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claimingId, setClaimingId] = useState('');

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const [availableCoupons, myCoupons] = await Promise.all([
        listAvailableCoupons(),
        listMyCoupons(),
      ]);
      setAvailable(availableCoupons);
      setMine(myCoupons);
    } catch (err) {
      setError(getErrorMessage(err, '加载优惠券失败'));
    } finally {
      setLoading(false);
    }
  }

  useDidShow(() => {
    void load();
  });

  async function claim(coupon: AvailableCoupon): Promise<void> {
    if (claimingId || coupon.claimedByMe || coupon.remainingQuantity <= 0) {
      return;
    }
    setClaimingId(coupon.id);
    try {
      await claimCoupon(coupon.id);
      await load();
      setTab('mine');
      void Taro.showToast({ title: '领取成功', icon: 'success' });
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '领取失败'), icon: 'none' });
    } finally {
      setClaimingId('');
    }
  }

  return (
    <View className='page'>
      <View className='coupon-tabs'>
        <View
          className={`coupon-tab ${tab === 'available' ? 'coupon-tab--active' : ''}`}
          onClick={() => setTab('available')}
        >
          <Text>领券中心</Text>
        </View>
        <View
          className={`coupon-tab ${tab === 'mine' ? 'coupon-tab--active' : ''}`}
          onClick={() => setTab('mine')}
        >
          <Text>我的优惠券（{mine.length}）</Text>
        </View>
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

      {loading && available.length === 0 && mine.length === 0 ? (
        <View className='empty'>加载中...</View>
      ) : null}

      {tab === 'available' ? (
        <>
          {!loading && available.length === 0 && !error ? (
            <View className='card empty'>暂无可领取的优惠券</View>
          ) : null}
          {available.map((coupon) => {
            const soldOut = !coupon.claimedByMe && coupon.remainingQuantity <= 0;
            return (
              <View key={coupon.id} className='card coupon-card'>
                <View className='coupon-card__amount'>
                  <Text className='coupon-card__value'>{formatPrice(coupon.discountCents)}</Text>
                  <Text className='muted'>满 {formatPrice(coupon.thresholdCents)} 可用</Text>
                </View>
                <View className='coupon-card__body'>
                  <View className='subtitle'>{coupon.title}</View>
                  <View className='muted'>
                    有效期至 {formatDateTime(coupon.validUntil)}
                  </View>
                  <View className='muted'>
                    剩余 {coupon.remainingQuantity} / {coupon.totalQuantity} 张
                  </View>
                </View>
                <View
                  className={`btn btn--small ${
                    coupon.claimedByMe || soldOut || claimingId === coupon.id ? 'btn--disabled' : ''
                  }`}
                  onClick={() => void claim(coupon)}
                >
                  <Text>
                    {claimingId === coupon.id
                      ? '领取中...'
                      : coupon.claimedByMe
                        ? '已领取'
                        : soldOut
                          ? '已抢光'
                          : '领取'}
                  </Text>
                </View>
              </View>
            );
          })}
        </>
      ) : (
        <>
          {!loading && mine.length === 0 && !error ? (
            <View className='card empty'>还没有优惠券，去领券中心看看吧</View>
          ) : null}
          {mine.map((coupon) => {
            const usable =
              coupon.status === 'AVAILABLE' && !coupon.expired && !coupon.notStarted;
            return (
              <View key={coupon.id} className={`card coupon-card ${usable ? '' : 'coupon-card--dim'}`}>
                <View className='coupon-card__amount'>
                  <Text className='coupon-card__value'>{formatPrice(coupon.discountCents)}</Text>
                  <Text className='muted'>满 {formatPrice(coupon.thresholdCents)} 可用</Text>
                </View>
                <View className='coupon-card__body'>
                  <View className='subtitle'>{coupon.title}</View>
                  <View className='muted'>
                    有效期至 {formatDateTime(coupon.validUntil)}
                  </View>
                  {coupon.usedAt ? (
                    <View className='muted'>使用时间 {formatDateTime(coupon.usedAt)}</View>
                  ) : null}
                </View>
                <Text className={`tag ${usable ? '' : 'tag--muted'}`}>
                  {myCouponStatusLabel(coupon)}
                </Text>
              </View>
            );
          })}
        </>
      )}
    </View>
  );
}

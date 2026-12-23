import { Image, Text, Textarea, View } from '@tarojs/components';
import Taro, { useDidShow } from '@tarojs/taro';
import { useRef, useState } from 'react';
import { formatBusinessHours, formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import { createOrder, getDefaultStore, listAddresses, listMyCoupons, mockPay, quoteCart } from '../../api/shop';
import type { Address, MyCoupon, QuoteResponse, StoreInfo } from '../../api/types';
import { clearCart, getCart, type CartItem } from '../../cart';
import { formatDateTime } from '../../utils/format';
import './index.scss';

const SELECTED_ADDRESS_KEY = 'supermarket_selected_address_id';

function newIdempotencyKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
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

export default function CheckoutPage() {
  const [store, setStore] = useState<StoreInfo | null>(null);
  const [items, setItems] = useState<CartItem[]>([]);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [coupons, setCoupons] = useState<MyCoupon[]>([]);
  const [selectedCouponId, setSelectedCouponId] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [remark, setRemark] = useState('');
  const idempotencyKey = useRef('');

  const selectedAddress = addresses.find((address) => address.id === selectedAddressId) ?? null;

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
      const [result, myCoupons, addressList] = await Promise.all([
        quoteCart(storeInfo.id, cartItems.map(toQuoteItem)),
        listMyCoupons(),
        listAddresses(),
      ]);
      setQuote(result);
      setSelectedCouponId('');
      setCoupons(
        myCoupons.filter(
          (coupon) => coupon.status === 'AVAILABLE' && !coupon.expired && !coupon.notStarted,
        ),
      );
      setAddresses(addressList);
      let storedSelectedId = '';
      try {
        const stored = Taro.getStorageSync(SELECTED_ADDRESS_KEY);
        storedSelectedId = typeof stored === 'string' ? stored : '';
        Taro.removeStorageSync(SELECTED_ADDRESS_KEY);
      } catch {
        storedSelectedId = '';
      }
      const nextAddress =
        addressList.find((address) => address.id === storedSelectedId) ??
        addressList.find((address) => address.isDefault) ??
        addressList[0] ??
        null;
      setSelectedAddressId(nextAddress?.id ?? '');
    } catch (err) {
      setError(getErrorMessage(err, '获取订单报价失败'));
    } finally {
      setLoading(false);
    }
  }

  async function selectCoupon(coupon: MyCoupon | null): Promise<void> {
    if (applyingCoupon || !store || items.length === 0) {
      return;
    }
    const nextCouponId = coupon?.id ?? '';
    if (nextCouponId === selectedCouponId) {
      return;
    }
    setApplyingCoupon(true);
    try {
      const result = await quoteCart(
        store.id,
        items.map(toQuoteItem),
        nextCouponId || undefined,
      );
      setQuote(result);
      setSelectedCouponId(nextCouponId);
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '优惠券不可用'), icon: 'none' });
    } finally {
      setApplyingCoupon(false);
    }
  }

  useDidShow(() => {
    void load();
  });

  async function submitOrder(): Promise<void> {
    if (submitting || !store || !quote || items.length === 0) {
      return;
    }
    if (!store.effectiveOpen) {
      void Taro.showToast({ title: '门店已打烊，暂无法下单', icon: 'none' });
      return;
    }
    if (!selectedAddress) {
      void Taro.showToast({ title: '请选择收货地址', icon: 'none' });
      return;
    }

    setSubmitting(true);
    try {
      const key = idempotencyKey.current || newIdempotencyKey();
      idempotencyKey.current = key;
      const order = await createOrder(
        {
          storeId: store.id,
          items: items.map(toQuoteItem),
          addressId: selectedAddress.id,
          remark: remark.trim() || undefined,
          customerCouponId: selectedCouponId || undefined,
        },
        key,
      );
      idempotencyKey.current = '';
      clearCart();

      try {
        const modal = await Taro.showModal({
          title: '订单已创建',
          content: `应付 ${formatPrice(order.totalCents - order.discountCents)}，是否立即模拟支付？`,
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

          {store && !store.effectiveOpen ? (
            <View className='checkout-notice'>
              <Text>
                门店已打烊（营业时间：
                {formatBusinessHours(store.openTime, store.closeTime)}），当前暂无法提交订单。
              </Text>
            </View>
          ) : null}

          <View
            className='card'
            onClick={() => void Taro.navigateTo({ url: '/pages/addresses/index?select=1' })}
          >
            <View className='row-between' style={{ marginBottom: '16rpx' }}>
              <Text className='title'>收货地址</Text>
              <Text className='muted'>{selectedAddress ? '切换地址' : '选择/新增地址'}</Text>
            </View>
            {selectedAddress ? (
              <>
                <View className='checkout-address__head'>
                  <Text className='subtitle'>{selectedAddress.receiverName}</Text>
                  <Text className='muted'>{selectedAddress.receiverPhone}</Text>
                  {selectedAddress.isDefault ? <Text className='tag'>默认</Text> : null}
                </View>
                <View className='checkout-address__detail'>{selectedAddress.fullAddress}</View>
              </>
            ) : (
              <View className='muted'>还没有收货地址，点击这里新增并选择</View>
            )}
          </View>

          <View className='card'>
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
                当前门店：{store.name}（{store.address}），营业时间{' '}
                {formatBusinessHours(store.openTime, store.closeTime)}，配送范围{' '}
                {store.deliveryRadiusKm} km。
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
                  {line.productImageUrl ? (
                    <Image
                      className='checkout-line__thumb'
                      src={resolveAssetUrl(line.productImageUrl)}
                      mode='aspectFill'
                    />
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View className='subtitle'>{line.productName}</View>
                    <View className='muted'>
                      {line.pricingMode === 'WEIGHT'
                        ? `${line.skuName} · 约 ${line.estimatedWeightGrams}g`
                        : `${line.skuName} × ${line.quantity}`}
                    </View>
                  </View>
                  <View>
                    <View className='subtitle'>{formatPrice(line.subtotalCents)}</View>
                    <View className='muted'>
                      {formatPrice(line.unitPriceCents)}
                      {line.pricingMode === 'WEIGHT' ? '/500g' : '/件'}
                    </View>
                  </View>
                </View>
              ))}
              <View className='divider' />
              <View className='row-between'>
                <Text className='subtitle'>商品合计</Text>
                <Text className='subtitle'>{formatPrice(quote.totalCents)}</Text>
              </View>
              {quote.discountCents > 0 ? (
                <View className='row-between' style={{ marginTop: '12rpx' }}>
                  <Text className='subtitle'>优惠券抵扣</Text>
                  <Text className='subtitle' style={{ color: '#d9382f' }}>
                    -{formatPrice(quote.discountCents)}
                  </Text>
                </View>
              ) : null}
              <View className='divider' />
              <View className='row-between'>
                <Text className='subtitle'>应付金额</Text>
                <Text className='price' style={{ fontSize: '36rpx' }}>
                  {formatPrice(quote.payableCents)}
                </Text>
              </View>
            </View>
          ) : null}

          {quote ? (
            <View className='card'>
              <View className='row-between' style={{ marginBottom: '12rpx' }}>
                <Text className='title'>优惠券</Text>
                <Text
                  className='muted'
                  onClick={() => void Taro.navigateTo({ url: '/pages/coupons/index' })}
                >
                  去领券
                </Text>
              </View>
              {coupons.length === 0 ? (
                <View className='muted'>暂无可用优惠券</View>
              ) : (
                coupons.map((coupon) => {
                  const eligible = coupon.thresholdCents <= quote.totalCents;
                  const selected = coupon.id === selectedCouponId;
                  return (
                    <View
                      key={coupon.id}
                      className={`checkout-coupon ${
                        selected ? 'checkout-coupon--selected' : ''
                      } ${!eligible || applyingCoupon ? 'checkout-coupon--disabled' : ''}`}
                      onClick={() => {
                        if (!eligible || applyingCoupon) {
                          return;
                        }
                        void selectCoupon(selected ? null : coupon);
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <View className='subtitle'>{coupon.title}</View>
                        <View className='muted'>
                          满 {formatPrice(coupon.thresholdCents)} 减{' '}
                          {formatPrice(coupon.discountCents)} · 有效期至{' '}
                          {formatDateTime(coupon.validUntil)}
                        </View>
                        {!eligible ? (
                          <View className='muted'>
                            还差 {formatPrice(coupon.thresholdCents - quote.totalCents)} 可用
                          </View>
                        ) : null}
                      </View>
                      <Text className={`tag ${selected ? '' : 'tag--muted'}`}>
                        {selected
                          ? `已减 ${formatPrice(quote.discountCents)}`
                          : eligible
                            ? '使用'
                            : '未达门槛'}
                      </Text>
                    </View>
                  );
                })
              )}
              {selectedCouponId ? (
                <View
                  className='muted'
                  style={{ marginTop: '12rpx' }}
                  onClick={() => void selectCoupon(null)}
                >
                  不使用优惠券
                </View>
              ) : null}
            </View>
          ) : null}

          <View className='bottom-bar'>
            <View>
              <View className='muted'>应付金额</View>
              <View className='price' style={{ fontSize: '38rpx' }}>
                {quote ? formatPrice(quote.payableCents) : '-'}
              </View>
            </View>
            <View
              className={`btn ${!quote || submitting || !store?.effectiveOpen ? 'btn--disabled' : ''}`}
              style={{ flex: 1, maxWidth: '380rpx' }}
              onClick={() => void submitOrder()}
            >
              <Text>
                {submitting
                  ? '提交中...'
                  : store && !store.effectiveOpen
                    ? '门店已打烊'
                    : '提交订单并模拟支付'}
              </Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

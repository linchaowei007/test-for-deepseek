import { Image, Text, View } from '@tarojs/components';
import Taro, { useDidShow, useLoad } from '@tarojs/taro';
import { useState } from 'react';
import { formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import { getStorefront, listStores } from '../../api/shop';
import type { StorefrontProduct, StorefrontResponse, StorefrontSku } from '../../api/types';
import { addToCart, getCartCount } from '../../cart';
import './index.scss';

export default function Index() {
  const [data, setData] = useState<StorefrontResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cartCount, setCartCount] = useState(0);

  async function loadStorefront(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const stores = await listStores();
      const store = stores[0];
      if (!store) {
        throw new Error('暂无可用的门店，请先执行种子数据');
      }
      const result = await getStorefront(store.id);
      setData(result);
    } catch (err) {
      setError(getErrorMessage(err, '加载商品失败'));
    } finally {
      setLoading(false);
    }
  }

  useLoad(() => {
    void loadStorefront();
  });

  useDidShow(() => {
    setCartCount(getCartCount());
  });

  function handleAdd(product: StorefrontProduct, sku: StorefrontSku): void {
    if (!data) {
      return;
    }
    if (!data.store.isOpen) {
      void Taro.showToast({ title: '门店休息中', icon: 'none' });
      return;
    }
    if (sku.availableStock <= 0) {
      void Taro.showToast({ title: '该规格已售罄', icon: 'none' });
      return;
    }
    if (sku.pricingMode === 'WEIGHT') {
      openProduct(product.id);
      return;
    }
    addToCart(
      {
        skuId: sku.id,
        productName: product.name,
        skuName: sku.name,
        productImageUrl: product.images?.[0]?.url,
        unitPriceCents: sku.priceCents,
        pricingMode: sku.pricingMode,
      },
      1,
    );
    setCartCount(getCartCount());
    void Taro.showToast({ title: '已加入购物车', icon: 'success' });
  }

  function openProduct(productId: string): void {
    if (!data) {
      return;
    }
    void Taro.navigateTo({
      url: `/pages/product/index?id=${encodeURIComponent(productId)}&storeId=${encodeURIComponent(data.store.id)}`,
    });
  }

  return (
    <View className='page'>
      {error ? (
        <View className='error'>
          <Text>{error}</Text>
          <View className='btn btn--small btn--ghost' style={{ marginTop: '16rpx' }} onClick={() => void loadStorefront()}>
            <Text>重试</Text>
          </View>
        </View>
      ) : null}

      {loading && !data ? <View className='empty'>加载中...</View> : null}

      {data ? (
        <>
          <View className='card index-hero'>
            <View className='index-hero__name'>{data.store.name}</View>
            <View className='index-hero__address'>{data.store.address}</View>
            <View className='index-hero__footer'>
              <Text className='tag' style={{ background: 'rgba(255,255,255,0.2)', color: '#fff' }}>
                {data.store.isOpen ? '营业中 · 3 km 即时配送' : '休息中'}
              </Text>
              <Text style={{ fontSize: '24rpx', opacity: 0.9 }}>
                配送半径 {data.store.deliveryRadiusKm} km
              </Text>
            </View>
          </View>

          <View className='index-nav'>
            <View className='index-nav__item' onClick={() => void Taro.navigateTo({ url: '/pages/cart/index' })}>
              <Text>购物车</Text>
              {cartCount > 0 ? <Text className='index-nav__badge'>{cartCount}</Text> : null}
            </View>
            <View className='index-nav__item' onClick={() => void Taro.navigateTo({ url: '/pages/coupons/index' })}>
              <Text>领券中心</Text>
            </View>
            <View className='index-nav__item' onClick={() => void Taro.navigateTo({ url: '/pages/orders/index' })}>
              <Text>我的订单</Text>
            </View>
          </View>

          {data.products.length === 0 ? (
            <View className='empty'>门店暂无可售商品</View>
          ) : (
            data.products.map((product) => (
              <View
                key={product.id}
                className='card product-card'
                onClick={() => openProduct(product.id)}
              >
                <View className='product-card__head'>
                  {product.images?.[0] ? (
                    <Image
                      className='product-card__cover'
                      src={resolveAssetUrl(product.images[0].url)}
                      mode='aspectFill'
                      lazyLoad
                    />
                  ) : null}
                  <View className='product-card__body'>
                    <View className='product-card__name'>{product.name}</View>
                    {product.description ? (
                      <View className='product-card__desc'>{product.description}</View>
                    ) : null}
                  </View>
                </View>
                {product.skus.map((sku) => (
                  <View key={sku.id} className='sku-row'>
                    <View>
                      <View className='sku-row__name'>{sku.name}</View>
                      <View className='sku-row__price'>
                        {formatPrice(sku.priceCents)}
                        {sku.pricingMode === 'WEIGHT' ? (
                          <Text className='muted'>/500g（称重）</Text>
                        ) : null}
                      </View>
                      <View className='muted'>
                        {sku.availableStock > 0 ? `库存 ${sku.availableStock}` : '已售罄'}
                      </View>
                    </View>
                    <View
                      className={`btn btn--small ${sku.availableStock <= 0 || !data.store.isOpen ? 'btn--disabled' : ''}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleAdd(product, sku);
                      }}
                    >
                      <Text>{sku.pricingMode === 'WEIGHT' ? '选重量' : '加入购物车'}</Text>
                    </View>
                  </View>
                ))}
              </View>
            ))
          )}
        </>
      ) : null}
    </View>
  );
}

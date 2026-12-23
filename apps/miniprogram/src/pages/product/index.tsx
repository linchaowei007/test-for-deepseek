import { Image, Input, Swiper, SwiperItem, Text, View } from '@tarojs/components';
import Taro, { useLoad, useRouter } from '@tarojs/taro';
import { useState } from 'react';
import { calculateWeightPriceCents, formatBusinessHours, formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import { getDefaultStoreId, getStorefront } from '../../api/shop';
import type { StoreInfo, StorefrontProduct } from '../../api/types';
import { addToCart, getCartCount } from '../../cart';
import './index.scss';

export default function ProductPage() {
  const router = useRouter();
  const productId = router.params.id ?? '';
  const routeStoreId = router.params.storeId ?? '';

  const [store, setStore] = useState<StoreInfo | null>(null);
  const [product, setProduct] = useState<StorefrontProduct | null>(null);
  const [skuId, setSkuId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [estimatedWeightGrams, setEstimatedWeightGrams] = useState('500');
  const [cartCount, setCartCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const storeId = routeStoreId || (await getDefaultStoreId());
      const data = await getStorefront(storeId);
      setStore(data.store);
      const found = data.products.find((entry) => entry.id === productId) ?? null;
      setProduct(found);
      if (found) {
        const preferred =
          found.skus.find((sku) => sku.availableStock > 0) ?? found.skus[0];
        setSkuId(preferred?.id ?? '');
        setQuantity(1);
        setEstimatedWeightGrams('500');
      }
    } catch (err) {
      setError(getErrorMessage(err, '加载商品详情失败'));
    } finally {
      setLoading(false);
      setCartCount(getCartCount());
    }
  }

  useLoad(() => {
    void load();
  });

  const selectedSku = product?.skus.find((sku) => sku.id === skuId) ?? null;
  const maxQuantity = selectedSku?.availableStock ?? 0;
  const isWeighed = selectedSku?.pricingMode === 'WEIGHT';
  const parsedWeight = Number(estimatedWeightGrams);
  const validWeight =
    !isWeighed ||
    (Number.isInteger(parsedWeight) && parsedWeight >= 1 && parsedWeight <= 100_000);
  const canAdd = Boolean(store?.effectiveOpen && selectedSku && maxQuantity > 0 && validWeight);
  const estimatedTotalCents =
    selectedSku == null
      ? null
      : isWeighed
        ? validWeight
          ? calculateWeightPriceCents(selectedSku.priceCents, parsedWeight)
          : null
        : selectedSku.priceCents * quantity;

  function changeSku(nextSkuId: string): void {
    setSkuId(nextSkuId);
    setQuantity(1);
    setEstimatedWeightGrams('500');
  }

  function changeQuantity(delta: number): void {
    setQuantity((current) => {
      const next = current + delta;
      if (next < 1) {
        return 1;
      }
      if (maxQuantity > 0 && next > maxQuantity) {
        return maxQuantity;
      }
      return next;
    });
  }

  function handleAdd(): void {
    if (!store || !product || !selectedSku) {
      return;
    }
    if (!store.effectiveOpen) {
      void Taro.showToast({ title: '门店休息中', icon: 'none' });
      return;
    }
    if (maxQuantity <= 0) {
      void Taro.showToast({ title: '该规格已售罄', icon: 'none' });
      return;
    }
    if (isWeighed) {
      if (!validWeight) {
        void Taro.showToast({ title: '请输入 1-100000 克的有效预估重量', icon: 'none' });
        return;
      }
      addToCart(
        {
          skuId: selectedSku.id,
          productName: product.name,
          skuName: selectedSku.name,
          productImageUrl: product.images?.[0]?.url,
          unitPriceCents: selectedSku.priceCents,
          pricingMode: 'WEIGHT',
          estimatedWeightGrams: parsedWeight,
        },
        1,
      );
    } else {
      addToCart(
        {
          skuId: selectedSku.id,
          productName: product.name,
          skuName: selectedSku.name,
          productImageUrl: product.images?.[0]?.url,
          unitPriceCents: selectedSku.priceCents,
          pricingMode: 'PIECE',
        },
        quantity,
      );
    }
    setCartCount(getCartCount());
    void Taro.showToast({ title: '已加入购物车', icon: 'success' });
  }

  return (
    <View className='page'>
      <View className='index-nav'>
        <View className='index-nav__item' onClick={() => void Taro.navigateBack()}>
          <Text>返回</Text>
        </View>
        <View
          className='index-nav__item'
          onClick={() => void Taro.navigateTo({ url: '/pages/cart/index' })}
        >
          <Text>购物车</Text>
          {cartCount > 0 ? <Text className='index-nav__badge'>{cartCount}</Text> : null}
        </View>
      </View>

      {error ? <View className='error'>{error}</View> : null}
      {loading ? <View className='empty'>加载中...</View> : null}

      {!loading && !product && !error ? (
        <View className='empty'>商品不存在或已下架</View>
      ) : null}

      {product && store ? (
        <>
          <View className='card product-hero'>
            {product.images && product.images.length > 0 ? (
              product.images.length > 1 ? (
                <Swiper className='product-hero__swiper' indicatorDots circular>
                  {product.images.map((image, index) => (
                    <SwiperItem key={image.id ?? `${image.url}-${index}`}>
                      <Image
                        className='product-hero__image'
                        src={resolveAssetUrl(image.url)}
                        mode='aspectFill'
                      />
                    </SwiperItem>
                  ))}
                </Swiper>
              ) : (
                <Image
                  className='product-hero__image product-hero__image--single'
                  src={resolveAssetUrl(product.images[0]?.url)}
                  mode='aspectFill'
                />
              )
            ) : null}
            <View className='product-hero__name'>{product.name}</View>
            {product.description ? (
              <View className='product-hero__desc'>{product.description}</View>
            ) : null}
            <View className='muted' style={{ marginTop: '12rpx' }}>
              {store.name} · {store.effectiveOpen ? '营业中' : '休息中'} ·{' '}
              {formatBusinessHours(store.openTime, store.closeTime)}
            </View>
          </View>

          <View className='card'>
            <View className='subtitle'>选择规格</View>
            <View className='sku-chips'>
              {product.skus.map((sku) => (
                <View
                  key={sku.id}
                  className={`sku-chip ${sku.id === skuId ? 'sku-chip--active' : ''} ${
                    sku.availableStock <= 0 ? 'sku-chip--disabled' : ''
                  }`}
                  onClick={() => changeSku(sku.id)}
                >
                  <View>{sku.name}</View>
                  <View className='sku-chip__price'>
                    {formatPrice(sku.priceCents)}
                    {sku.pricingMode === 'WEIGHT' ? '/500g' : ''}
                  </View>
                  <View className='muted'>
                    {sku.availableStock > 0 ? `库存 ${sku.availableStock}` : '已售罄'}
                  </View>
                </View>
              ))}
            </View>

            <View className='divider' />

            {isWeighed ? (
              <>
                <View className='row-between'>
                  <View className='subtitle'>预估重量（克）</View>
                  <View className='weight-input-row'>
                    <Input
                      className='input weight-input'
                      type='number'
                      value={estimatedWeightGrams}
                      maxlength={6}
                      placeholder='例如 500'
                      onInput={(event) => setEstimatedWeightGrams(event.detail.value)}
                    />
                    <Text className='muted'>克</Text>
                  </View>
                </View>
                <View className='muted' style={{ marginTop: '12rpx' }}>
                  按预估重量收款，出库按实际称重多退少补
                </View>
              </>
            ) : (
              <View className='row-between'>
                <View className='subtitle'>数量</View>
                <View className='quantity'>
                  <View className='quantity__btn' onClick={() => changeQuantity(-1)}>
                    <Text>-</Text>
                  </View>
                  <Text className='quantity__value'>{quantity}</Text>
                  <View className='quantity__btn' onClick={() => changeQuantity(1)}>
                    <Text>+</Text>
                  </View>
                </View>
              </View>
            )}
          </View>

          <View className='bottom-bar'>
            <View>
              <View className='muted'>{isWeighed ? '预估合计' : '合计'}</View>
              <View className='price' style={{ fontSize: '36rpx' }}>
                {estimatedTotalCents == null ? '-' : formatPrice(estimatedTotalCents)}
              </View>
            </View>
            <View
              className={`btn ${canAdd ? '' : 'btn--disabled'}`}
              style={{ flex: 1, maxWidth: '360rpx' }}
              onClick={handleAdd}
            >
              <Text>加入购物车</Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

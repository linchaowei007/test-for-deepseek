import { Image, Input, ScrollView, Text, View } from '@tarojs/components';
import Taro, { useDidShow, useLoad, useReachBottom } from '@tarojs/taro';
import { useRef, useState } from 'react';
import { formatBusinessHours, formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import { getStorefront, listStorefrontCategories, listStores } from '../../api/shop';
import type {
  StoreInfo,
  StorefrontCategory,
  StorefrontProduct,
  StorefrontSku,
} from '../../api/types';
import { addToCart, getCartCount } from '../../cart';
import './index.scss';

const PAGE_SIZE = 10;

export default function Index() {
  const [store, setStore] = useState<StoreInfo | null>(null);
  const [categories, setCategories] = useState<StorefrontCategory[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [cartCount, setCartCount] = useState(0);
  const requestIdRef = useRef(0);
  const loadMoreRef = useRef<() => void>(() => {});

  async function fetchProductPage(
    targetStoreId: string,
    targetPage: number,
    options: { append?: boolean; categoryId?: string; keyword?: string } = {},
  ): Promise<void> {
    const requestId = ++requestIdRef.current;
    const append = options.append ?? false;
    const categoryId = options.categoryId ?? activeCategoryId;
    const targetKeyword = options.keyword ?? keyword;

    if (append) {
      setLoadingMore(true);
    } else {
      setProducts([]);
      setPage(1);
      setTotal(0);
      setHasMore(false);
      setLoading(true);
    }
    setError('');

    try {
      const result = await getStorefront(targetStoreId, {
        categoryId: categoryId || undefined,
        keyword: targetKeyword || undefined,
        page: targetPage,
        pageSize: PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) {
        return;
      }
      setStore(result.store);
      setProducts((current) => (append ? [...current, ...result.products] : result.products));
      setPage(targetPage);
      setTotal(result.pagination.total);
      setHasMore(result.pagination.hasMore);
    } catch (err) {
      if (requestId !== requestIdRef.current) {
        return;
      }
      setError(getErrorMessage(err, '加载商品失败'));
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  async function loadStorefront(): Promise<void> {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError('');
    setProducts([]);
    setActiveCategoryId('');
    setKeyword('');
    setSearchInput('');
    try {
      const stores = await listStores();
      const firstStore = stores[0];
      if (!firstStore) {
        throw new Error('暂无可用的门店，请先执行种子数据');
      }
      if (requestId !== requestIdRef.current) {
        return;
      }
      setStore(firstStore);
      const storeCategories = await listStorefrontCategories(firstStore.id);
      if (requestId !== requestIdRef.current) {
        return;
      }
      setCategories(storeCategories);
      await fetchProductPage(firstStore.id, 1, {
        append: false,
        categoryId: '',
        keyword: '',
      });
    } catch (err) {
      if (requestId !== requestIdRef.current) {
        return;
      }
      setError(getErrorMessage(err, '加载商品失败'));
      setLoading(false);
    }
  }

  function selectCategory(categoryId: string): void {
    if (!store || categoryId === activeCategoryId) {
      return;
    }
    setActiveCategoryId(categoryId);
    void fetchProductPage(store.id, 1, {
      append: false,
      categoryId,
      keyword,
    });
  }

  function submitSearch(): void {
    const nextKeyword = searchInput.trim();
    setKeyword(nextKeyword);
    if (!store) {
      return;
    }
    void fetchProductPage(store.id, 1, {
      append: false,
      categoryId: activeCategoryId,
      keyword: nextKeyword,
    });
  }

  function clearSearch(): void {
    setSearchInput('');
    setKeyword('');
    if (!store) {
      return;
    }
    void fetchProductPage(store.id, 1, {
      append: false,
      categoryId: activeCategoryId,
      keyword: '',
    });
  }

  function loadMore(): void {
    if (!store || loading || loadingMore || !hasMore) {
      return;
    }
    void fetchProductPage(store.id, page + 1, { append: true });
  }

  loadMoreRef.current = loadMore;

  useLoad(() => {
    void loadStorefront();
  });

  useReachBottom(() => {
    loadMoreRef.current();
  });

  useDidShow(() => {
    setCartCount(getCartCount());
  });

  function handleAdd(product: StorefrontProduct, sku: StorefrontSku): void {
    if (!store) {
      return;
    }
    if (!store.effectiveOpen) {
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
    if (!store) {
      return;
    }
    void Taro.navigateTo({
      url: `/pages/product/index?id=${encodeURIComponent(productId)}&storeId=${encodeURIComponent(store.id)}`,
    });
  }

  const hasFilter = Boolean(keyword || activeCategoryId);

  return (
    <View className='page'>
      {error ? (
        <View className='error'>
          <Text>{error}</Text>
          <View
            className='btn btn--small btn--ghost'
            style={{ marginTop: '16rpx' }}
            onClick={() => void loadStorefront()}
          >
            <Text>重试</Text>
          </View>
        </View>
      ) : null}

      {loading && !store ? <View className='empty'>加载中...</View> : null}

      {store ? (
        <>
          <View className='card index-hero'>
            <View className='index-hero__name'>{store.name}</View>
            <View className='index-hero__address'>{store.address}</View>
            <View className='index-hero__address'>
              营业时间：{formatBusinessHours(store.openTime, store.closeTime)}
            </View>
            <View className='index-hero__footer'>
              <Text className='tag' style={{ background: 'rgba(255,255,255,0.2)', color: '#fff' }}>
                {store.effectiveOpen ? '营业中 · 3 km 即时配送' : '休息中'}
              </Text>
              <Text style={{ fontSize: '24rpx', opacity: 0.9 }}>
                配送半径 {store.deliveryRadiusKm} km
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

          <View className='search-bar'>
            <Input
              className='search-input'
              value={searchInput}
              maxlength={50}
              placeholder='搜索商品名称或描述'
              confirmType='search'
              onInput={(event) => setSearchInput(event.detail.value)}
              onConfirm={submitSearch}
            />
            {searchInput || keyword ? (
              <View className='search-clear' onClick={clearSearch}>
                <Text>清空</Text>
              </View>
            ) : null}
            <View className='search-btn' onClick={submitSearch}>
              <Text>搜索</Text>
            </View>
          </View>

          <ScrollView className='category-tabs' scrollX>
            <View className='category-tabs__inner'>
              <View
                className={`category-tab ${activeCategoryId === '' ? 'category-tab--active' : ''}`}
                onClick={() => selectCategory('')}
              >
                <Text>全部</Text>
              </View>
              {categories.map((category) => (
                <View
                  key={category.id}
                  className={`category-tab ${
                    activeCategoryId === category.id ? 'category-tab--active' : ''
                  }`}
                  onClick={() => selectCategory(category.id)}
                >
                  <Text>{category.name}</Text>
                  <Text className='category-tab__count'>{category.productCount}</Text>
                </View>
              ))}
            </View>
          </ScrollView>

          {loading && products.length === 0 ? <View className='empty'>加载中...</View> : null}

          {!loading && !error && products.length === 0 ? (
            <View className='empty'>
              {hasFilter ? '没有找到相关商品' : '门店暂无可售商品'}
            </View>
          ) : null}

          {products.map((product) => (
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
                    className={`btn btn--small ${sku.availableStock <= 0 || !store.effectiveOpen ? 'btn--disabled' : ''}`}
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
          ))}

          {products.length > 0 ? (
            <View className='list-footer'>
              {loadingMore ? (
                <Text className='muted'>加载中...</Text>
              ) : hasMore ? (
                <View className='btn btn--small btn--ghost load-more' onClick={loadMore}>
                  <Text>加载更多</Text>
                </View>
              ) : (
                <Text className='muted'>已显示全部 {total} 件商品</Text>
              )}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

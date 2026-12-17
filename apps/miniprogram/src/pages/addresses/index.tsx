import { Text, View } from '@tarojs/components';
import Taro, { useDidShow, useRouter } from '@tarojs/taro';
import { useState } from 'react';
import { getErrorMessage } from '../../api/http';
import { deleteAddress, listAddresses, setDefaultAddress } from '../../api/shop';
import type { Address } from '../../api/types';
import './index.scss';

export const SELECTED_ADDRESS_KEY = 'supermarket_selected_address_id';

export default function AddressesPage() {
  const router = useRouter();
  const selecting = router.params.select === '1';
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      const list = await listAddresses();
      setAddresses(list);
    } catch (err) {
      setError(getErrorMessage(err, '获取地址列表失败'));
    } finally {
      setLoading(false);
    }
  }

  useDidShow(() => {
    void load();
  });

  function chooseAddress(address: Address): void {
    if (!selecting) {
      return;
    }
    Taro.setStorageSync(SELECTED_ADDRESS_KEY, address.id);
    void Taro.navigateBack();
  }

  function addAddress(): void {
    void Taro.navigateTo({ url: '/pages/address-edit/index' });
  }

  function editAddress(address: Address): void {
    void Taro.navigateTo({
      url: `/pages/address-edit/index?id=${encodeURIComponent(address.id)}`,
    });
  }

  async function makeDefault(address: Address): Promise<void> {
    if (busyId) {
      return;
    }
    setBusyId(address.id);
    try {
      await setDefaultAddress(address.id);
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '设置失败'), icon: 'none' });
    } finally {
      setBusyId('');
    }
  }

  async function removeAddress(address: Address): Promise<void> {
    if (busyId) {
      return;
    }
    try {
      const modal = await Taro.showModal({
        title: '删除地址',
        content: `确认删除「${address.receiverName} ${address.fullAddress}」吗？`,
        confirmText: '删除',
        confirmColor: '#c62828',
      });
      if (!modal.confirm) {
        return;
      }
      setBusyId(address.id);
      await deleteAddress(address.id);
      if (Taro.getStorageSync(SELECTED_ADDRESS_KEY) === address.id) {
        Taro.removeStorageSync(SELECTED_ADDRESS_KEY);
      }
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '删除失败'), icon: 'none' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <View className='page'>
      {selecting ? <View className='muted address-hint'>请选择本次订单的收货地址</View> : null}

      {loading ? <View className='empty'>加载中...</View> : null}

      {!loading && error ? (
        <View className='error'>
          <View>{error}</View>
          <View className='btn btn--small btn--ghost' onClick={() => void load()}>
            <Text>重试</Text>
          </View>
        </View>
      ) : null}

      {!loading && !error && addresses.length === 0 ? (
        <View className='card empty'>还没有收货地址，点击下方按钮新增</View>
      ) : null}

      {!loading && !error
        ? addresses.map((address) => (
            <View
              key={address.id}
              className={`card address-card ${selecting ? 'address-card--selectable' : ''}`}
            >
              <View className='address-card__content' onClick={() => chooseAddress(address)}>
                <View className='row-between'>
                  <View className='row address-card__head'>
                    <Text className='title'>{address.receiverName}</Text>
                    <Text className='muted'>{address.receiverPhone}</Text>
                    {address.isDefault ? <Text className='tag'>默认</Text> : null}
                  </View>
                  {selecting ? <Text className='tag'>选择</Text> : null}
                </View>
                <View className='address-card__detail'>{address.fullAddress}</View>
              </View>
              <View className='btn-row'>
                {!address.isDefault ? (
                  <View
                    className={`btn btn--small btn--ghost ${
                      busyId === address.id ? 'btn--disabled' : ''
                    }`}
                    onClick={() => void makeDefault(address)}
                  >
                    <Text>设为默认</Text>
                  </View>
                ) : null}
                <View
                  className='btn btn--small btn--ghost'
                  onClick={() => editAddress(address)}
                >
                  <Text>编辑</Text>
                </View>
                <View
                  className={`btn btn--small btn--danger ${
                    busyId === address.id ? 'btn--disabled' : ''
                  }`}
                  onClick={() => void removeAddress(address)}
                >
                  <Text>删除</Text>
                </View>
              </View>
            </View>
          ))
        : null}

      <View className='bottom-bar'>
        <View className='btn' style={{ flex: 1 }} onClick={addAddress}>
          <Text>新增收货地址</Text>
        </View>
      </View>
    </View>
  );
}

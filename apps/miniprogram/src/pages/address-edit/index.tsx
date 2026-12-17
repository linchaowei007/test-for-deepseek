import { Input, Switch, Text, View } from '@tarojs/components';
import Taro, { useLoad } from '@tarojs/taro';
import { useState } from 'react';
import { getErrorMessage } from '../../api/http';
import { createAddress, getAddress, reverseGeocode, updateAddress } from '../../api/shop';
import type { AddressPayload } from '../../api/types';
import './index.scss';

export default function AddressEditPage() {
  const [addressId, setAddressId] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [detail, setDetail] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  const [isCurrentDefault, setIsCurrentDefault] = useState(false);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);

  useLoad((params) => {
    const id = params.id ?? '';
    if (id) {
      setAddressId(id);
      void loadAddress(id);
    }
  });

  async function loadAddress(id: string): Promise<void> {
    setLoading(true);
    try {
      const address = await getAddress(id);
      setReceiverName(address.receiverName);
      setReceiverPhone(address.receiverPhone);
      setProvince(address.province);
      setCity(address.city);
      setDistrict(address.district);
      setDetail(address.detail);
      setLatitude(address.latitude);
      setLongitude(address.longitude);
      setIsDefault(address.isDefault);
      setIsCurrentDefault(address.isDefault);
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '加载地址失败'), icon: 'none' });
    } finally {
      setLoading(false);
    }
  }

  async function pickLocation(): Promise<void> {
    if (picking) {
      return;
    }
    setPicking(true);
    try {
      const location = await Taro.chooseLocation({});
      setLatitude(location.latitude);
      setLongitude(location.longitude);
      try {
        const resolved = await reverseGeocode(location.latitude, location.longitude);
        setProvince(resolved.province);
        setCity(resolved.city);
        setDistrict(resolved.district);
        setDetail(resolved.detail || location.name || location.address);
      } catch (geoError) {
        const fallbackDetail = location.name || location.address || '';
        if (fallbackDetail) {
          setDetail(fallbackDetail);
        }
        void Taro.showToast({
          title: getErrorMessage(geoError, '地址解析失败，请手动填写'),
          icon: 'none',
        });
      }
    } catch {
      // 用户取消选点
    } finally {
      setPicking(false);
    }
  }

  async function save(): Promise<void> {
    if (saving) {
      return;
    }
    const trimmedName = receiverName.trim();
    const trimmedPhone = receiverPhone.trim();
    const trimmedProvince = province.trim();
    const trimmedCity = city.trim();
    const trimmedDistrict = district.trim();
    const trimmedDetail = detail.trim();
    if (!trimmedName) {
      void Taro.showToast({ title: '请填写收货人', icon: 'none' });
      return;
    }
    if (!/^1\d{10}$/.test(trimmedPhone)) {
      void Taro.showToast({ title: '请填写正确的手机号', icon: 'none' });
      return;
    }
    if (latitude === null || longitude === null) {
      void Taro.showToast({ title: '请先在地图上选择收货位置', icon: 'none' });
      return;
    }
    if (!trimmedProvince || !trimmedCity || !trimmedDistrict) {
      void Taro.showToast({ title: '请填写省市区', icon: 'none' });
      return;
    }
    if (!trimmedDetail) {
      void Taro.showToast({ title: '请填写详细地址', icon: 'none' });
      return;
    }

    const payload: AddressPayload = {
      receiverName: trimmedName,
      receiverPhone: trimmedPhone,
      province: trimmedProvince,
      city: trimmedCity,
      district: trimmedDistrict,
      detail: trimmedDetail,
      latitude,
      longitude,
      isDefault,
    };

    setSaving(true);
    try {
      if (addressId) {
        await updateAddress(addressId, payload);
      } else {
        await createAddress(payload);
      }
      await Taro.navigateBack();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '保存地址失败'), icon: 'none' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <View className='page'>
      {loading ? <View className='empty'>加载中...</View> : null}

      {!loading ? (
        <>
          <View className='card'>
            <View className='title' style={{ marginBottom: '20rpx' }}>
              联系人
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
          </View>

          <View className='card'>
            <View className='row-between' style={{ marginBottom: '20rpx' }}>
              <Text className='title'>收货位置</Text>
              <View
                className={`btn btn--small ${picking ? 'btn--disabled' : ''}`}
                onClick={() => void pickLocation()}
              >
                <Text>{picking ? '定位中...' : '地图选点'}</Text>
              </View>
            </View>
            {latitude !== null && longitude !== null ? (
              <View className='muted' style={{ marginBottom: '20rpx' }}>
                已选坐标：{latitude.toFixed(6)}, {longitude.toFixed(6)}
              </View>
            ) : (
              <View className='muted' style={{ marginBottom: '20rpx' }}>
                请点击“地图选点”选择收货位置，用于配送范围校验
              </View>
            )}
            <View className='field'>
              <View className='field__label'>省</View>
              <Input
                className='input'
                value={province}
                maxlength={50}
                placeholder='例如：北京市'
                onInput={(event) => setProvince(event.detail.value)}
              />
            </View>
            <View className='field'>
              <View className='field__label'>市</View>
              <Input
                className='input'
                value={city}
                maxlength={50}
                placeholder='例如：北京市'
                onInput={(event) => setCity(event.detail.value)}
              />
            </View>
            <View className='field'>
              <View className='field__label'>区/县</View>
              <Input
                className='input'
                value={district}
                maxlength={50}
                placeholder='例如：东城区'
                onInput={(event) => setDistrict(event.detail.value)}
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
            <View className='row-between address-default'>
              <Text className='subtitle'>设为默认地址</Text>
              <Switch
                checked={isDefault}
                disabled={isCurrentDefault}
                color='#16a34a'
                onChange={(event) => setIsDefault(event.detail.value)}
              />
            </View>
            {isCurrentDefault ? (
              <View className='muted'>默认地址不能直接取消，可在地址列表设置其他默认地址</View>
            ) : null}
          </View>

          <View className='bottom-bar'>
            <View
              className={`btn ${saving ? 'btn--disabled' : ''}`}
              style={{ flex: 1 }}
              onClick={() => void save()}
            >
              <Text>{saving ? '保存中...' : '保存地址'}</Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

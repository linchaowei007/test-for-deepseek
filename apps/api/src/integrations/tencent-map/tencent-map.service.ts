import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { formatFullAddress } from '../../addresses/address.util';

export interface ReverseGeocodeResult {
  province: string;
  city: string;
  district: string;
  detail: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
}

interface TencentGeocoderResponse {
  status: number;
  message?: string;
  result?: {
    address?: string;
    address_component?: {
      province?: string;
      city?: string;
      district?: string;
      street?: string;
      street_number?: string;
    };
    formatted_addresses?: {
      recommend?: string;
    };
  };
}

@Injectable()
export class TencentMapService {
  isMockEnabled(): boolean {
    return process.env.TENCENT_MAP_MOCK === 'true' || !process.env.TENCENT_MAP_KEY;
  }

  async reverseGeocode(latitude: number, longitude: number): Promise<ReverseGeocodeResult> {
    if (this.isMockEnabled()) {
      const mock = {
        province: '北京市',
        city: '北京市',
        district: '东城区',
        detail: '演示路 2 号',
      };
      return {
        ...mock,
        formattedAddress: formatFullAddress(mock),
        latitude,
        longitude,
      };
    }

    const key = process.env.TENCENT_MAP_KEY ?? '';
    const location = `${latitude},${longitude}`;
    const url = `https://apis.map.qq.com/ws/geocoder/v1/?location=${encodeURIComponent(
      location,
    )}&key=${encodeURIComponent(key)}&get_poi=0`;

    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    } catch {
      throw new AppError(ErrorCode.INTERNAL_ERROR, '腾讯位置服务请求失败', 502);
    }
    if (!response.ok) {
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        `腾讯位置服务请求失败（${response.status}）`,
        502,
      );
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new AppError(ErrorCode.INTERNAL_ERROR, '腾讯位置服务响应解析失败', 502);
    }
    if (typeof parsed !== 'object' || parsed === null) {
      throw new AppError(ErrorCode.INTERNAL_ERROR, '腾讯位置服务响应解析失败', 502);
    }
    const body = parsed as TencentGeocoderResponse;
    if (body.status !== 0 || !body.result) {
      throw new AppError(
        ErrorCode.INTERNAL_ERROR,
        `逆地址解析失败${body.message ? `：${body.message}` : ''}`,
        502,
      );
    }

    const component = body.result.address_component ?? {};
    const province = component.province ?? '';
    const city = component.city ?? '';
    const district = component.district ?? '';
    const streetDetail = [component.street, component.street_number].filter(Boolean).join('');
    const detail =
      streetDetail ||
      body.result.formatted_addresses?.recommend ||
      body.result.address ||
      district;
    const formattedAddress =
      formatFullAddress({ province, city, district, detail }) ||
      body.result.formatted_addresses?.recommend ||
      body.result.address ||
      '';

    return {
      province,
      city,
      district,
      detail,
      formattedAddress,
      latitude,
      longitude,
    };
  }
}

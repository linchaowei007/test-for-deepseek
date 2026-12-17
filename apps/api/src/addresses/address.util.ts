export interface AddressLike {
  province: string;
  city: string;
  district: string;
  detail: string;
}

export function formatFullAddress(address: AddressLike): string {
  const parts = [
    address.province,
    address.city && address.city !== address.province ? address.city : '',
    address.district,
    address.detail,
  ];
  return parts.filter((part) => part.length > 0).join('');
}

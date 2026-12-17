const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function distanceKm(
  originLatitude: number,
  originLongitude: number,
  targetLatitude: number,
  targetLongitude: number,
): number {
  const deltaLatitude = toRadians(targetLatitude - originLatitude);
  const deltaLongitude = toRadians(targetLongitude - originLongitude);
  const originLat = toRadians(originLatitude);
  const targetLat = toRadians(targetLatitude);
  const a =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(originLat) * Math.cos(targetLat) * Math.sin(deltaLongitude / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

export function isWithinDeliveryRange(
  storeLatitude: number,
  storeLongitude: number,
  radiusKm: number,
  targetLatitude: number,
  targetLongitude: number,
): boolean {
  return distanceKm(storeLatitude, storeLongitude, targetLatitude, targetLongitude) <= radiusKm;
}

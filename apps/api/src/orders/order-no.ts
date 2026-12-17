export function generateOrderNo(now: Date = new Date(), random = Math.floor(Math.random() * 1_000_000)): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const timestamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
  return `${timestamp}${String(random).padStart(6, '0')}`;
}

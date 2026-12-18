import { AppError, ErrorCode } from '@supermarket/shared';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
const DATA_URL_PATTERN = /^data:[^;,]+;base64,/;

export interface DetectedImageType {
  ext: 'jpg' | 'png' | 'webp';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  if (
    buffer.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => buffer[index] === byte)
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

export function decodeImageUpload(
  base64: string,
): { data: Buffer } & DetectedImageType {
  const payload = base64
    .trim()
    .replace(DATA_URL_PATTERN, '')
    .replace(/\s+/g, '');
  if (payload.length === 0) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '图片内容不能为空', 400);
  }
  if (payload.length > MAX_BASE64_LENGTH) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '图片大小不能超过 2MB', 400);
  }
  if (!BASE64_PATTERN.test(payload) || payload.length % 4 === 1) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '图片内容不是有效的 base64 数据', 400);
  }
  const data = Buffer.from(payload, 'base64');
  if (data.length === 0) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '图片内容不能为空', 400);
  }
  if (data.length > MAX_IMAGE_BYTES) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '图片大小不能超过 2MB', 400);
  }
  const detected = detectImageType(data);
  if (!detected) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '仅支持 JPEG、PNG、WebP 图片', 400);
  }
  return { data, ...detected };
}

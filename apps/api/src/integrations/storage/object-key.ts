import { AppError, ErrorCode } from '@supermarket/shared';

const OBJECT_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const MAX_OBJECT_KEY_LENGTH = 200;

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function isSafeObjectKey(objectKey: string): boolean {
  if (!objectKey || objectKey.length > MAX_OBJECT_KEY_LENGTH) {
    return false;
  }
  if (objectKey.includes('\\') || objectKey.includes('\0') || objectKey.startsWith('/')) {
    return false;
  }
  const segments = objectKey.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return false;
  }
  return OBJECT_KEY_PATTERN.test(objectKey);
}

export function assertSafeObjectKey(objectKey: string): void {
  if (!isSafeObjectKey(objectKey)) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '非法的对象键', 400);
  }
}

export function contentTypeForObjectKey(objectKey: string): string {
  const extension = objectKey.split('.').pop()?.toLowerCase() ?? '';
  return CONTENT_TYPES[extension] ?? 'application/octet-stream';
}

export function isAllowedImageKey(objectKey: string): boolean {
  return isSafeObjectKey(objectKey) && contentTypeForObjectKey(objectKey).startsWith('image/');
}

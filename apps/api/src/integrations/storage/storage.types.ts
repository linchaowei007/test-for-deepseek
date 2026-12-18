export interface StoredObjectData {
  data: Buffer;
  contentType: string;
}

export interface StorageDriver {
  put(objectKey: string, data: Buffer, contentType: string): Promise<void>;
  get(objectKey: string): Promise<StoredObjectData | null>;
  exists(objectKey: string): Promise<boolean>;
  delete(objectKey: string): Promise<void>;
  getPublicUrl(objectKey: string): string;
}

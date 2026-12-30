import { S3Disk, type StorageDisk } from '@nestjs/storage';
import type { AppConfig } from '../config/app-config.js';

/**
 * Where images that anyone may see are kept. A patient's file goes in it encrypted
 * only, through `PrivateFilesService`.
 * Null when its settings are missing: uploading is then off.
 */
export const PUBLIC_DISK = Symbol('PUBLIC_DISK');

export function publicDiskFrom(config: AppConfig): StorageDisk | null {
  const {
    S3_ENDPOINT,
    S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY,
    FILES_PUBLIC_BUCKET,
    FILES_PUBLIC_URL,
  } = config;
  if (
    !S3_ENDPOINT ||
    !S3_ACCESS_KEY_ID ||
    !S3_SECRET_ACCESS_KEY ||
    !FILES_PUBLIC_BUCKET ||
    !FILES_PUBLIC_URL
  ) {
    return null;
  }
  return new S3Disk({
    endpoint: S3_ENDPOINT,
    region: 'auto',
    forcePathStyle: true,
    bucket: FILES_PUBLIC_BUCKET,
    publicUrl: FILES_PUBLIC_URL,
    credentials: {
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    },
    timeout: '10s',
  });
}

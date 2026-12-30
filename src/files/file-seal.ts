import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV = 12;
const TAG = 16;

/**
 * Encrypts a patient's file. `name` is its key in the storage: a file that was
 * moved under another name does not open, and neither does a changed one.
 */
export function sealFile(key: Buffer, name: string, data: Buffer): Buffer {
  const iv = randomBytes(IV);
  const cipher = createCipheriv(ALGORITHM, key, iv).setAAD(Buffer.from(name));
  const body = [cipher.update(data), cipher.final()];
  return Buffer.concat([iv, cipher.getAuthTag(), ...body]);
}

/** Throws when the file was changed, or sealed with another key or name. */
export function openFile(key: Buffer, name: string, sealed: Buffer): Buffer {
  const decipher = createDecipheriv(ALGORITHM, key, sealed.subarray(0, IV), {
    authTagLength: TAG,
  })
    .setAAD(Buffer.from(name))
    .setAuthTag(sealed.subarray(IV, IV + TAG));
  return Buffer.concat([
    decipher.update(sealed.subarray(IV + TAG)),
    decipher.final(),
  ]);
}

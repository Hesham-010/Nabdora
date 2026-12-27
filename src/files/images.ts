import { HttpStatus } from '@nestjs/common';
import { detectContentType } from '@nestjs/storage';
import sharp from 'sharp';
import { AppException } from '../errors/app.exception.js';

const MB = 1024 * 1024;

interface ImageRule {
  maxBytes: number;
  /** The longest side after saving, in pixels. */
  side: number;
  /** The longest side of a second copy, for lists. */
  smallSide?: number;
}

const icon: ImageRule = { maxBytes: 2 * MB, side: 512 };
const picture: ImageRule = { maxBytes: 5 * MB, side: 1600, smallSide: 400 };

/** Every public image of the system. A new one is a line here. */
export const imageRules = {
  clinicLogo: icon,
  clinicImage: picture,
  specializationIcon: icon,
  specializationImage: picture,
  serviceImage: picture,
} satisfies Record<string, ImageRule>;

export type ImagePurpose = keyof typeof imageRules;

export const IMAGE_TYPE = 'image/webp';
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** A small file can unpack to gigabytes. A 48 megapixel phone photo fits. */
const MAX_PIXELS = 50_000_000;

export interface SavedImage {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * Draws the image again as WebP, no longer than `side`. The result holds pixels
 * only: no location of the photo, and no code hidden in the file.
 */
export async function redraw(
  upload: Buffer,
  side: number,
): Promise<SavedImage> {
  // Before sharp, which also opens SVG and other formats we do not want.
  if (!ALLOWED_TYPES.includes(detectContentType(upload) ?? '')) {
    throw new AppException(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'FILE_TYPE_NOT_ALLOWED',
    );
  }
  try {
    const { data, info } = await sharp(upload, {
      limitInputPixels: MAX_PIXELS,
      failOn: 'error',
    })
      .autoOrient()
      .resize(side, side, { fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw new AppException(HttpStatus.BAD_REQUEST, 'IMAGE_UNREADABLE');
  }
}

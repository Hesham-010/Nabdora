import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { LimitUploads } from '../auth/limit-attempts.js';
import { type ImagePurpose, imageRules } from './images.js';

/**
 * A route that takes one image in the form field `file`; read it with
 * `@UploadedFile()`. Guards run first, so nothing is received from someone
 * without the permission.
 */
export const UploadImage = (purpose: ImagePurpose) =>
  applyDecorators(
    LimitUploads(),
    UseInterceptors(
      FileInterceptor('file', {
        limits: { fileSize: imageRules[purpose].maxBytes, files: 1, fields: 0 },
      }),
    ),
  );

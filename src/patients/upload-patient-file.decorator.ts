import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { LimitUploads } from '../auth/limit-attempts.js';

const MAX_BYTES = 20 * 1024 * 1024;

/** A route that takes one patient's file in the form field `file`, with a few text fields beside it. */
export const UploadPatientFile = () =>
  applyDecorators(
    LimitUploads(),
    UseInterceptors(
      FileInterceptor('file', {
        limits: { fileSize: MAX_BYTES, files: 1, fields: 10, fieldSize: 2000 },
      }),
    ),
  );

import { applyDecorators, Header, StreamableFile } from '@nestjs/common';
import type { OpenedFile } from './services/patient-files.service.js';

/** No browser or proxy keeps a copy, and the browser does not guess another type. */
export const PrivateFile = () =>
  applyDecorators(
    Header('Cache-Control', 'private, no-store'),
    Header('X-Content-Type-Options', 'nosniff'),
  );

export const toFileResponse = (
  { data, type, isDownload }: OpenedFile,
  id: string,
) =>
  new StreamableFile(data, {
    type,
    length: data.length,
    disposition: `${isDownload ? 'attachment' : 'inline'}; filename="${id}.${type.split('/')[1]}"`,
  });

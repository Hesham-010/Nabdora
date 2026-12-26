import { HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type { ErrorCode } from '../i18n/messages.js';
import { AppException } from './app.exception.js';

/**
 * For `.catch()` of a write: a broken constraint of the database becomes its own
 * 409. Checking before the write would miss two requests at the same moment.
 */
export const onConstraint =
  (codes: Record<string, ErrorCode>) =>
  (error: unknown): never => {
    const name =
      error instanceof QueryFailedError
        ? String((error.driverError as { constraint?: string }).constraint)
        : '';
    throw Object.hasOwn(codes, name)
      ? new AppException(HttpStatus.CONFLICT, codes[name])
      : error;
  };

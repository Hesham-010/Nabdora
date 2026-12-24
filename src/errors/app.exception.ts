import { HttpException, type HttpStatus } from '@nestjs/common';
import type { ErrorCode, MessageKey } from '../i18n/messages.js';
import type { MessageParams } from '../i18n/translate.js';

export interface FieldError {
  field: string;
  code: string;
  message: MessageKey;
  params?: MessageParams;
}

/** The error services throw. It carries a message key; the filter translates it. */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    readonly params: MessageParams = {},
    readonly fields: FieldError[] = [],
  ) {
    super(code, status);
  }
}

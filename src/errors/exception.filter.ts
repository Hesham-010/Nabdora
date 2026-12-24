import {
  type ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request } from 'express';
import { QueryFailedError } from 'typeorm';
import type { ErrorCode } from '../i18n/messages.js';
import { requestLang, translate } from '../i18n/translate.js';
import { AppException } from './app.exception.js';

/** The body of every error response. */
export interface ErrorResponse {
  statusCode: number;
  code: ErrorCode;
  message: string;
  errors: { field: string; code: string; message: string }[];
}

const HTTP_CODES: Partial<Record<number, ErrorCode>> = {
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'TOO_MANY_REQUESTS',
  503: 'SERVICE_UNAVAILABLE',
};

const INVALID_DATA = [HttpStatus.BAD_REQUEST, 'INVALID_DATA'] as const;
const UNAVAILABLE = [
  HttpStatus.SERVICE_UNAVAILABLE,
  'SERVICE_UNAVAILABLE',
] as const;

/** PostgreSQL error codes, and Node's codes for a database that cannot be reached. */
const ERROR_CODES: Record<string, readonly [HttpStatus, ErrorCode]> = {
  '23505': [HttpStatus.CONFLICT, 'ALREADY_EXISTS'],
  '23P01': [HttpStatus.CONFLICT, 'CONFLICT'], // exclusion, such as overlapping times
  '23001': [HttpStatus.CONFLICT, 'RECORD_IN_USE'],
  '23503': [HttpStatus.BAD_REQUEST, 'REFERENCE_NOT_FOUND'],
  '23502': INVALID_DATA, // null in a required column
  '23514': INVALID_DATA, // check constraint
  '22001': INVALID_DATA, // text too long
  '22003': INVALID_DATA, // number out of range
  '22007': INVALID_DATA, // bad date
  '22008': INVALID_DATA, // date out of range
  '22P02': INVALID_DATA, // bad uuid, number or enum value
  '40001': UNAVAILABLE, // concurrent transactions: a retry succeeds
  '40P01': UNAVAILABLE, // deadlock
  '53300': UNAVAILABLE, // too many connections
  '57014': UNAVAILABLE, // statement timeout
  '57P01': UNAVAILABLE, // database shutting down
  '57P03': UNAVAILABLE, // database starting up
  ECONNREFUSED: UNAVAILABLE,
  ECONNRESET: UNAVAILABLE,
  ETIMEDOUT: UNAVAILABLE,
  ENOTFOUND: UNAVAILABLE,
};

/** Turns anything thrown during a request into one translated response. */
@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): void {
    const request = host.switchToHttp().getRequest<Request>();
    const lang = requestLang(request);
    const error = this.toAppException(exception);
    const statusCode = error.getStatus();

    if (statusCode >= 500 || exception instanceof QueryFailedError) {
      // path, not url: a search in the query string may be a patient's name.
      this.logger.error(
        `${request.method} ${request.path} ${statusCode}\n${describe(exception)}`,
      );
    }

    const body: ErrorResponse = {
      statusCode,
      code: error.code,
      message: translate(lang, error.code, error.params),
      errors: error.fields.map(({ field, code, message, params }) => ({
        field,
        code,
        message: translate(lang, message, params),
      })),
    };
    super.catch(new HttpException(body, statusCode), host);
  }

  private toAppException(exception: unknown): AppException {
    if (exception instanceof AppException) return exception;
    if (exception instanceof HttpException) {
      // @nestjs/authentication refuses the route before our code runs.
      if (exception.errorCode === 'email_unverified') {
        return new AppException(HttpStatus.FORBIDDEN, 'EMAIL_UNVERIFIED');
      }
      return fromStatus(exception.getStatus());
    }
    // Express middleware, such as a body that is too large or is not JSON.
    if (this.isHttpError(exception)) return fromStatus(exception.statusCode);

    const code = String((exception as { code?: unknown } | null)?.code);
    if (
      code === '23503' &&
      exception instanceof QueryFailedError &&
      /^\s*DELETE/i.test(exception.query)
    ) {
      return new AppException(HttpStatus.CONFLICT, 'RECORD_IN_USE');
    }
    if (Object.hasOwn(ERROR_CODES, code)) {
      return new AppException(...ERROR_CODES[code]);
    }
    return fromStatus(HttpStatus.INTERNAL_SERVER_ERROR);
  }
}

const fromStatus = (status: number) =>
  new AppException(
    status,
    HTTP_CODES[status] ?? (status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR'),
  );

/** The error for the server log, without the values of a failed query: they may be patient data. */
function describe(exception: unknown): string {
  if (!(exception instanceof Error)) return `Thrown value: ${typeof exception}`;
  if (!(exception instanceof QueryFailedError)) {
    return exception.stack ?? exception.message;
  }
  const { code, table, column, constraint } = exception.driverError as Error &
    Partial<Record<'code' | 'table' | 'column' | 'constraint', string>>;
  // Class 22 messages quote the bad value.
  const message = code?.startsWith('22') ? 'invalid value' : exception.message;
  const frames = exception.stack?.match(/^ {4}at .+$/gm) ?? [];
  return [
    `Database error ${code}: ${message}`,
    JSON.stringify({ table, column, constraint }),
    exception.query,
    ...frames,
  ].join('\n');
}

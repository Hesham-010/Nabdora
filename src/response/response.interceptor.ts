import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import type { ListQueryDto } from '../database/list-query.dto.js';

/** What a controller returns for a list: `new Page(items, total, query)`. */
export class Page<T> {
  readonly meta: { page: number; limit: number; total: number };

  constructor(
    readonly data: T[],
    total: number,
    { page, limit }: ListQueryDto,
  ) {
    this.meta = { page, limit, total };
  }
}

/** Puts what a controller returns under `data`. Errors are shaped by `AllExceptionsFilter`. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler): Observable<unknown> {
    // shortcut: only files skip the wrapping; add an opt-out with the first SSE, streaming or dynamic redirect route.
    return next
      .handle()
      .pipe(
        map((body: unknown) =>
          body instanceof Page || body instanceof StreamableFile
            ? body
            : { data: body ?? null },
        ),
      );
  }
}

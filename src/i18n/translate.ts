import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { type Lang, type MessageKey, messages } from './messages.js';

export type MessageParams = Record<string, unknown>;

/** The `x-lang` header: `en` (or `en-US`) is English, anything else is Arabic. */
export const requestLang = (request: Request): Lang =>
  /^\s*en\b/i.test(String(request.headers['x-lang'])) ? 'en' : 'ar';

/** Controller parameter holding the request's language: `@ReqLang() lang: Lang`. */
export const ReqLang = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    requestLang(ctx.switchToHttp().getRequest<Request>()),
);

/** Clinic data in the reader's language, or in Arabic when the English is missing. */
export const localize = <T extends string | null>(
  lang: Lang,
  ar: T,
  en: string | null,
): T | string => (lang === 'en' && en) || ar;

export const translate = (
  lang: Lang,
  key: MessageKey,
  params: MessageParams = {},
): string =>
  messages[key][lang].replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(params, name)
      ? [params[name]].flat().join(', ')
      : placeholder,
  );

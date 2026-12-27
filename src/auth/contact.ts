import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import type { MessageKey } from '../i18n/messages.js';

/** One form for one number: `01001234567`, `٠١٠٠١٢٣٤٥٦٧` and `+20 100 123 4567` are the same. */
export const normalizePhone = (value: string): string =>
  value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\s().\-\u200e\u200f]/g, '')
    .replace(/^00/, '+')
    // shortcut: a number without a country code is Egyptian, ask for the country when clinics outside Egypt join.
    .replace(/^01(?=\d{9}$)/, '+201');

export const normalizeEmail = (value: string): string =>
  value.trim().normalize('NFC').toLowerCase();

const onStrings = (normalize: (value: string) => string) =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalize(value) : value,
  );

export const ToPhone = () => onStrings(normalizePhone);
export const ToEmail = () => onStrings(normalizeEmail);
export const Trim = () => onStrings((value) => value.trim());

/** Text that is not empty, without spaces around it. */
export const IsText = (maxLength: number) =>
  applyDecorators(Trim(), IsString(), IsNotEmpty(), MaxLength(maxLength));

/** A name in the website's links. */
export const IsSlug = () =>
  applyDecorators(
    Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
      message: 'SLUG_INVALID' satisfies MessageKey,
    }),
    MaxLength(60),
  );

/** Validates a field only when it was sent. Unlike `@IsOptional()`, null is refused. */
export const IfSent = () =>
  ValidateIf((_, value: unknown) => value !== undefined);

import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app.exception.js';
import type { PriceType } from './clinic-service.entity.js';

interface Price {
  priceType: PriceType;
  price: number | null;
}

/**
 * The price a service has after a change. Every service has one, except those
 * priced after the exam. Changing to `after_exam` clears the old price.
 */
export function changePrice(old: Price | null, sent: Partial<Price>): Price {
  const priceType = sent.priceType ?? old!.priceType;
  const price =
    sent.price === undefined && priceType !== 'after_exam'
      ? (old?.price ?? null)
      : (sent.price ?? null);
  if ((price === null) !== (priceType === 'after_exam')) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'PRICE_TYPE_MISMATCH');
  }
  return { priceType, price };
}

import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app.exception.js';
import type { ClinicService } from '../services/clinic-service.entity.js';
import type { Invoice } from './payment.entities.js';

/** The sums of an invoice's entries. */
export interface Totals {
  paid: number;
  discount: number;
}

export const nothing: Totals = { paid: 0, discount: 0 };

/** What the patient still owes on it. */
export const dueOf = (
  { total, voidedAt }: Pick<Invoice, 'total' | 'voidedAt'>,
  { paid, discount }: Totals,
): number => (voidedAt ? 0 : total - discount - paid);

/**
 * The price of one on an invoice. `recorded` is what the doctor wrote in the
 * visit, null or undefined when they did not. Whoever issues the invoice fills
 * in a price only when neither the clinic nor the doctor set it.
 */
export function priceOf(
  service: Pick<ClinicService, 'price' | 'priceType'>,
  recorded: number | null | undefined,
  sent: number | undefined,
): number {
  const set =
    recorded ?? (service.priceType === 'fixed' ? service.price : null);
  if (set !== null) {
    if (sent !== undefined && sent !== set) {
      throw new AppException(HttpStatus.CONFLICT, 'PRICE_IS_FIXED');
    }
    return set;
  }
  const price = sent ?? service.price;
  if (price === null) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'PRICE_REQUIRED');
  }
  if (service.price !== null && price < service.price) {
    throw new AppException(HttpStatus.CONFLICT, 'PRICE_TOO_LOW');
  }
  return price;
}

/** One amount over several invoices: the first is paid in full before the next. */
export function share<T extends { due: number }>(
  amount: number,
  owed: T[],
): { to: T; amount: number }[] {
  const shares = [];
  for (const to of owed) {
    const part = Math.min(amount, to.due);
    if (part > 0) shares.push({ to, amount: part });
    amount -= part;
  }
  return shares;
}

/** Piasters as a person reads them: 50050 is 500.50. */
export const inPounds = (piasters: number): string =>
  (piasters / 100).toLocaleString('en', {
    minimumFractionDigits: piasters % 100 ? 2 : 0,
  });

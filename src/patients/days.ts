import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app.exception.js';

/** Such as 2026-12-30. Days written this way compare as text. */
// shortcut: every clinic is on Egypt's time, take the clinic's own when one opens outside it.
export const today = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** Whether someone born on `birthDate` is younger than `years` on `day`. */
export const isYounger = (
  birthDate: string,
  years: number,
  day = today(),
): boolean =>
  `${Number(birthDate.slice(0, 4)) + years}${birthDate.slice(4)}` > day;

export function assertNotFuture(day: string | null | undefined): void {
  if (day && day > today()) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'DATE_IN_FUTURE');
  }
}

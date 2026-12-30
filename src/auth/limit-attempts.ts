import { applyDecorators, UseGuards } from '@nestjs/common';
import {
  minutes,
  normalizeIp,
  SkipThrottle,
  Throttle,
  ThrottlerGuard,
  type ThrottlerOptions,
} from '@nestjs/throttler';
import { normalizeEmail, normalizePhone } from './contact.js';

type Req = {
  ip?: string;
  body?: { phone?: unknown; email?: unknown };
  user?: { id: string } | null;
};

/** The account the body names, or the signed-in one. Runs before validation, so it may be anything. */
function accountOf(req: Req): string {
  const { phone, email } = req.body ?? {};
  if (typeof phone === 'string') return normalizePhone(phone);
  if (typeof email === 'string') return normalizeEmail(email);
  return req.user?.id ?? '';
}

// shortcut: counted in this process's memory, move to shared storage when a second instance runs.
export const throttlers: ThrottlerOptions[] = [
  // A whole clinic shares one IP address.
  { name: 'ip', ttl: minutes(15), limit: 30 },
  {
    name: 'account',
    ttl: minutes(15),
    limit: 5,
    skipIf: (context) => !accountOf(context.switchToHttp().getRequest<Req>()),
    getTracker: (req: Req) => `${accountOf(req)}|${normalizeIp(req.ip ?? '')}`,
  },
];

/** For routes that check a password or send an email. */
export const LimitAttempts = () => UseGuards(ThrottlerGuard);

/** Counts per user only: a whole clinic shares one IP address. */
export const LimitUploads = () =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true }),
    Throttle({ account: { ttl: minutes(1), limit: 20 } }),
  );

/** For a search that shows patients of other branches: counts per user, whatever they search for. */
export const LimitLookups = () =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true }),
    Throttle({
      account: {
        ttl: minutes(15),
        limit: 30,
        getTracker: ({ user }: Req) => user?.id ?? '',
      },
    }),
  );

/** Bookings of one patient account, whatever the IP. */
export const LimitBookings = () =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ ip: true }),
    Throttle({
      account: {
        ttl: minutes(15),
        limit: 10,
        getTracker: ({ user }: Req) => user?.id ?? '',
      },
    }),
  );

/** Counts per email whatever the phone or the IP: each registration sends an email. */
export const LimitRegistrations = () =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    Throttle({
      account: {
        ttl: minutes(15),
        limit: 10,
        getTracker: ({ body }: Req) =>
          typeof body?.email === 'string' ? normalizeEmail(body.email) : '',
      },
    }),
  );

/** Counts per address whatever the IP, so nobody can flood an inbox. */
export const LimitEmails = () =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    Throttle({
      account: {
        ttl: minutes(15),
        limit: 3,
        getTracker: (req: Req) => accountOf(req),
      },
    }),
  );

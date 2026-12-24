import type { TokenPair } from '@nestjs/authentication';
import type { CookieOptions, Request, Response } from 'express';

/** How long a device stays signed in without being used, and at most. */
export const IDLE_DAYS = 7;
export const ABSOLUTE_DAYS = 30;

// __Host-: the browser takes it from this host only, over HTTPS (or localhost).
const options: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
};

/** The refresh token stays in a cookie page scripts cannot read. One per side, so both can be open. */
export class RefreshCookie {
  private readonly name: string;

  constructor(side: 'dashboard' | 'website') {
    this.name = `__Host-${side}-refresh`;
  }

  read(request: Request): string | undefined {
    return request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${this.name}=`))
      ?.slice(this.name.length + 1);
  }

  /** Sets the cookie and returns what goes in the body. */
  send(response: Response, { refreshToken, ...body }: TokenPair) {
    response.cookie(this.name, refreshToken, {
      ...options,
      maxAge: IDLE_DAYS * 24 * 60 * 60 * 1000,
    });
    return body;
  }

  clear(response: Response): void {
    response.clearCookie(this.name, options);
  }
}

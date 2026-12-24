import type { AuthenticationStorage, JwtClaims } from '@nestjs/authentication';

/** The id of the token's session, or null once the device was signed out. */
export async function liveSessionId(
  storage: AuthenticationStorage,
  { sub, sid }: JwtClaims,
): Promise<string | null> {
  if (typeof sid !== 'string') return null;
  const session = await storage.sessions.getSession(sid);
  return session && session.userId === sub && session.expiresAt > new Date()
    ? session.id
    : null;
}

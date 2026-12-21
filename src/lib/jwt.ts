import crypto from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env.js';

const JWT_ISSUER = 'resourcebooking-api';
const JWT_AUDIENCE = 'resourcebooking-client';

export interface AccessTokenPayload extends JwtPayload {
  sub: string;
  role: Role;
  sid: string;
  type: 'access';
}

export interface RefreshTokenPayload extends JwtPayload {
  sub: string;
  sid: string;
  jti: string;
  type: 'refresh';
}

const accessTtlSeconds = env.JWT_ACCESS_TTL_SECONDS;
export const refreshTtlSeconds = env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60;

export function signAccessToken(user: { id: string; role: Role }, sessionId: string): string {
  return jwt.sign(
    { sub: user.id, role: user.role, sid: sessionId, type: 'access' },
    env.JWT_ACCESS_SECRET,
    {
      expiresIn: accessTtlSeconds,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    },
  );
}

export function signRefreshToken(userId: string, sessionId: string): string {
  return jwt.sign(
    {
      sub: userId,
      sid: sessionId,
      jti: crypto.randomUUID(),
      type: 'refresh',
    },
    env.JWT_REFRESH_SECRET,
    {
      expiresIn: refreshTtlSeconds,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    },
  );
}

function verifyToken<T extends JwtPayload>(
  token: string,
  secret: string,
  expectedType: T['type'],
): T {
  const decoded = jwt.verify(token, secret, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    typeof decoded.sub !== 'string' ||
    typeof decoded.sid !== 'string' ||
    decoded.type !== expectedType
  ) {
    throw new Error('Invalid token payload');
  }

  if (
    expectedType === 'access' &&
    typeof (decoded as Partial<AccessTokenPayload>).role !== 'string'
  ) {
    throw new Error('Invalid access token payload');
  }
  if (
    expectedType === 'refresh' &&
    typeof (decoded as Partial<RefreshTokenPayload>).jti !== 'string'
  ) {
    throw new Error('Invalid refresh token payload');
  }

  return decoded as T;
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return verifyToken<AccessTokenPayload>(token, env.JWT_ACCESS_SECRET, 'access');
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return verifyToken<RefreshTokenPayload>(token, env.JWT_REFRESH_SECRET, 'refresh');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function tokenHashesMatch(token: string, storedHash: string): boolean {
  const actual = Buffer.from(hashToken(token), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function getAccessTokenExpiresIn(): number {
  return accessTtlSeconds;
}

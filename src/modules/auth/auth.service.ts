import crypto from 'node:crypto';
import type { UserPublic } from '../users/users.select.js';
import { userPublicSelect } from '../users/users.select.js';
import { prisma } from '../../lib/prisma.js';
import {
  getAccessTokenExpiresIn,
  hashToken,
  refreshTtlSeconds,
  signAccessToken,
  signRefreshToken,
  tokenHashesMatch,
  verifyRefreshToken,
} from '../../lib/jwt.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { normalizeEmail } from '../../utils/format.js';
import { ConflictError, UnauthorizedError } from '../../utils/errors.js';
import { authRepository } from './auth.repository.js';
import { usersRepository } from '../users/users.repository.js';
import type { LoginInput, RegisterInput } from './auth.validators.js';

export interface SessionContext {
  ipAddress?: string;
  userAgent?: string;
}

export interface AuthTokens {
  tokenType: 'Bearer';
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
}

export interface AuthResult {
  user: UserPublic;
  tokens: AuthTokens;
}

function buildTokens(
  user: { id: string; role: UserPublic['role'] },
  sessionId: string,
  refreshToken: string,
): AuthTokens {
  return {
    tokenType: 'Bearer',
    accessToken: signAccessToken(user, sessionId),
    refreshToken,
    accessTokenExpiresIn: getAccessTokenExpiresIn(),
  };
}

function sessionExpiry(): Date {
  return new Date(Date.now() + refreshTtlSeconds * 1000);
}

export const authService = {
  async register(input: RegisterInput, context: SessionContext): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const existing = await usersRepository.findByEmailWithPassword(email);
    if (existing) {
      throw new ConflictError('Пользователь с таким email уже существует', 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await hashPassword(input.password);
    const sessionId = crypto.randomUUID();
    const expiresAt = sessionExpiry();

    const registration = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          middleName: input.middleName ?? null,
          position: input.position ?? null,
          department: input.department ?? null,
          phone: input.phone ?? null,
          role: 'USER',
          isActive: true,
        },
        select: userPublicSelect,
      });

      const actualRefreshToken = signRefreshToken(created.id, sessionId);
      await authRepository.createSession(tx, {
        id: sessionId,
        userId: created.id,
        refreshTokenHash: hashToken(actualRefreshToken),
        expiresAt,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      });

      return { created, actualRefreshToken };
    });

    return {
      user: registration.created,
      tokens: buildTokens(registration.created, sessionId, registration.actualRefreshToken),
    };
  },

  async login(input: LoginInput, context: SessionContext): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const user = await usersRepository.findByEmailWithPassword(email);
    const validPassword = user ? await verifyPassword(input.password, user.passwordHash) : false;

    if (!user || !user.isActive || user.deletedAt !== null || !validPassword) {
      throw new UnauthorizedError('Неверный email или пароль', 'INVALID_CREDENTIALS');
    }

    const sessionId = crypto.randomUUID();
    const refreshToken = signRefreshToken(user.id, sessionId);
    const expiresAt = sessionExpiry();

    await authRepository.createSession(prisma, {
      id: sessionId,
      userId: user.id,
      refreshTokenHash: hashToken(refreshToken),
      expiresAt,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });

    const { passwordHash: _passwordHash, deletedAt: _deletedAt, ...publicUser } = user;
    void _passwordHash;
    void _deletedAt;

    return {
      user: publicUser,
      tokens: buildTokens(user, sessionId, refreshToken),
    };
  },

  async refresh(refreshToken: string): Promise<AuthResult> {
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw new UnauthorizedError(
        'Refresh-токен недействителен или срок его действия истёк',
        'INVALID_REFRESH_TOKEN',
      );
    }

    const session = await authRepository.findSessionForRefresh(payload.sid);
    const now = new Date();

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now.getTime() ||
      !session.user.isActive ||
      session.user.deletedAt !== null
    ) {
      throw new UnauthorizedError(
        'Refresh-токен недействителен или срок его действия истёк',
        'INVALID_REFRESH_TOKEN',
      );
    }

    if (!tokenHashesMatch(refreshToken, session.refreshTokenHash)) {
      // A rotated token was presented again. Revoking the session limits the damage
      // if an attacker obtained a copy of an already-used refresh token.
      await authRepository.revokeSession(session.id);
      throw new UnauthorizedError(
        'Refresh-токен недействителен или уже был использован',
        'INVALID_REFRESH_TOKEN',
      );
    }

    const nextRefreshToken = signRefreshToken(session.userId, session.id);
    const nextHash = hashToken(nextRefreshToken);
    const expiresAt = sessionExpiry();
    const rotated = await authRepository.rotateSession(
      session.id,
      session.refreshTokenHash,
      nextHash,
      expiresAt,
    );

    if (!rotated) {
      throw new UnauthorizedError(
        'Refresh-токен недействителен или уже был использован',
        'INVALID_REFRESH_TOKEN',
      );
    }

    const { deletedAt: _deletedAt, ...publicUser } = session.user;
    void _deletedAt;

    return {
      user: publicUser,
      tokens: {
        tokenType: 'Bearer',
        accessToken: signAccessToken(session.user, session.id),
        refreshToken: nextRefreshToken,
        accessTokenExpiresIn: getAccessTokenExpiresIn(),
      },
    };
  },

  async logout(refreshToken: string): Promise<void> {
    try {
      const payload = verifyRefreshToken(refreshToken);
      await authRepository.revokeSession(payload.sid);
    } catch {
      // Logout is intentionally idempotent for invalid or expired tokens.
    }
  },

  async logoutAll(userId: string): Promise<void> {
    await authRepository.revokeAllSessions(userId);
  },
};

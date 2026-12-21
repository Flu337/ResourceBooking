import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import { userPublicSelect } from '../users/users.select.js';

export const authRepository = {
  async createSession(db: DbClient, data: Prisma.SessionUncheckedCreateInput): Promise<void> {
    await db.session.create({ data });
  },

  async findSessionForRefresh(sessionId: string) {
    return prisma.session.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        userId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        user: {
          select: {
            ...userPublicSelect,
            deletedAt: true,
          },
        },
      },
    });
  },

  async rotateSession(
    sessionId: string,
    previousHash: string,
    nextHash: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const result = await prisma.session.updateMany({
      where: {
        id: sessionId,
        refreshTokenHash: previousHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { refreshTokenHash: nextHash, expiresAt },
    });
    return result.count === 1;
  },

  async revokeSession(sessionId: string): Promise<void> {
    await prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  async revokeAllSessions(userId: string): Promise<void> {
    await prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  async findSessionWithUserById(id: string) {
    return prisma.session.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            ...userPublicSelect,
            deletedAt: true,
          },
        },
      },
    });
  },
};

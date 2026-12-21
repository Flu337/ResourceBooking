import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { UnauthorizedError } from '../utils/errors.js';

export const authenticate: RequestHandler = async (req, _res, next) => {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith('Bearer ')) {
    next(new UnauthorizedError('Требуется действующий access-токен', 'UNAUTHORIZED'));
    return;
  }

  const token = authorization.slice('Bearer '.length).trim();
  if (!token) {
    next(new UnauthorizedError('Требуется действующий access-токен', 'UNAUTHORIZED'));
    return;
  }

  try {
    const payload = verifyAccessToken(token);

    if (payload.type !== 'access') {
      throw new Error('Unexpected token type');
    }

    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            firstName: true,
            lastName: true,
            isActive: true,
            deletedAt: true,
          },
        },
      },
    });

    const now = new Date();
    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now.getTime() ||
      !session.user.isActive ||
      session.user.deletedAt !== null
    ) {
      throw new Error('Session is not active');
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
      role: session.user.role,
      firstName: session.user.firstName,
      lastName: session.user.lastName,
      sessionId: session.id,
    };
    next();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      next(error);
      return;
    }
    next(
      new UnauthorizedError('Токен недействителен или срок его действия истёк', 'INVALID_TOKEN'),
    );
  }
};

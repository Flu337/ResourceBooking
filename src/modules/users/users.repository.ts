import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import type { DirectoryQuery, ListUsersQuery } from './users.validators.js';
import {
  userDirectorySelect,
  userPublicSelect,
  type UserDirectoryEntry,
  type UserPublic,
} from './users.select.js';

export interface UserWithPassword extends UserPublic {
  passwordHash: string;
  deletedAt: Date | null;
}

export const usersRepository = {
  async findByEmailWithPassword(email: string, db: DbClient = prisma) {
    return db.user.findUnique({
      where: { email },
      select: {
        ...userPublicSelect,
        passwordHash: true,
        deletedAt: true,
      },
    });
  },

  async findById(id: string, db: DbClient = prisma) {
    return db.user.findFirst({
      where: { id, deletedAt: null },
      select: userPublicSelect,
    });
  },

  async findAuthById(id: string, db: DbClient = prisma) {
    return db.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...userPublicSelect,
        passwordHash: true,
        deletedAt: true,
      },
    });
  },

  async list(query: ListUsersQuery) {
    const where: Prisma.UserWhereInput = {};

    if (!query.includeDeleted) {
      where.deletedAt = null;
    }
    if (query.role) {
      where.role = query.role;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.search) {
      where.OR = [
        { email: { contains: query.search, mode: 'insensitive' } },
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { position: { contains: query.search, mode: 'insensitive' } },
        { department: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.UserOrderByWithRelationInput[] =
      query.sortBy === 'lastName'
        ? [{ lastName: query.sortOrder }, { firstName: query.sortOrder }]
        : query.sortBy === 'email'
          ? [{ email: query.sortOrder }]
          : query.sortBy === 'role'
            ? [{ role: query.sortOrder }, { lastName: 'asc' }]
            : [{ createdAt: query.sortOrder }];

    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: { ...userPublicSelect, deletedAt: true },
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.user.count({ where }),
    ]);

    return { items, total };
  },

  async directory(query: DirectoryQuery): Promise<{ items: UserDirectoryEntry[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      isActive: true,
      ...(query.search
        ? {
            OR: [
              { firstName: { contains: query.search, mode: 'insensitive' } },
              { lastName: { contains: query.search, mode: 'insensitive' } },
              { middleName: { contains: query.search, mode: 'insensitive' } },
              { position: { contains: query.search, mode: 'insensitive' } },
              { department: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: userDirectorySelect,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.user.count({ where }),
    ]);

    return { items, total };
  },

  async countOtherActiveAdmins(excludeId: string, db: DbClient = prisma): Promise<number> {
    return db.user.count({
      where: {
        id: { not: excludeId },
        role: 'ADMIN',
        isActive: true,
        deletedAt: null,
      },
    });
  },

  async hasUpcomingBookings(userId: string, now: Date, db: DbClient = prisma): Promise<boolean> {
    const booking = await db.booking.findFirst({
      where: {
        status: 'ACTIVE',
        startAt: { gt: now },
        OR: [{ organizerId: userId }, { participants: { some: { userId } } }],
      },
      select: { id: true },
    });
    return booking !== null;
  },
};

import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import type { ListResourcesQuery } from './resources.validators.js';
import { resourceSelect, type ResourceRecord } from './resources.select.js';

export interface LockedResource {
  id: string;
  name: string;
  isActive: boolean;
  deletedAt: Date | null;
}

export const resourcesRepository = {
  async list(query: ListResourcesQuery, includeDeleted: boolean) {
    const where: Prisma.ResourceWhereInput = {};

    if (!includeDeleted) where.deletedAt = null;
    if (query.categoryId) where.categoryId = query.categoryId;
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.managerId) where.managers = { some: { userId: query.managerId } };
    if (query.location) where.location = { contains: query.location, mode: 'insensitive' };
    if (query.capacityMin !== undefined || query.capacityMax !== undefined) {
      where.capacity = {
        ...(query.capacityMin !== undefined ? { gte: query.capacityMin } : {}),
        ...(query.capacityMax !== undefined ? { lte: query.capacityMax } : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
        { location: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.ResourceOrderByWithRelationInput[] =
      query.sortBy === 'name'
        ? [{ name: query.sortOrder }]
        : query.sortBy === 'capacity'
          ? [{ capacity: query.sortOrder }, { name: 'asc' }]
          : query.sortBy === 'updatedAt'
            ? [{ updatedAt: query.sortOrder }]
            : [{ createdAt: query.sortOrder }];

    const [items, total] = await prisma.$transaction([
      prisma.resource.findMany({
        where,
        select: resourceSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.resource.count({ where }),
    ]);

    return { items, total };
  },

  async findById(
    id: string,
    options: { includeDeleted?: boolean; db?: DbClient } = {},
  ): Promise<ResourceRecord | null> {
    return options.db
      ? options.db.resource.findFirst({
          where: { id, ...(options.includeDeleted ? {} : { deletedAt: null }) },
          select: resourceSelect,
        })
      : prisma.resource.findFirst({
          where: { id, ...(options.includeDeleted ? {} : { deletedAt: null }) },
          select: resourceSelect,
        });
  },

  async lockForBooking(
    tx: Prisma.TransactionClient,
    resourceId: string,
  ): Promise<LockedResource | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"::text AS "id"
      FROM "resources"
      WHERE "id" = ${resourceId}::uuid AND "deleted_at" IS NULL
      FOR UPDATE
    `;

    if (rows.length === 0) return null;

    return tx.resource.findUnique({
      where: { id: resourceId },
      select: { id: true, name: true, isActive: true, deletedAt: true },
    });
  },

  async findActiveManagers(ids: string[], db: DbClient = prisma): Promise<Array<{ id: string }>> {
    return db.user.findMany({
      where: {
        id: { in: ids },
        role: 'RESOURCE_MANAGER',
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });
  },
};

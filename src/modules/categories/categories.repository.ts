import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import type { ListCategoriesQuery } from './categories.validators.js';

export const categorySelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      resources: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.ResourceCategorySelect;

export type CategoryRecord = Prisma.ResourceCategoryGetPayload<{ select: typeof categorySelect }>;

export function presentCategory(category: CategoryRecord) {
  const { _count, ...rest } = category;
  return { ...rest, resourcesCount: _count.resources };
}

export const categoriesRepository = {
  async list(query: ListCategoriesQuery) {
    const where: Prisma.ResourceCategoryWhereInput = query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {};

    const orderBy: Prisma.ResourceCategoryOrderByWithRelationInput =
      query.sortBy === 'name' ? { name: query.sortOrder } : { createdAt: query.sortOrder };

    const [items, total] = await prisma.$transaction([
      prisma.resourceCategory.findMany({
        where,
        select: categorySelect,
        orderBy: [orderBy, { name: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.resourceCategory.count({ where }),
    ]);

    return { items, total };
  },

  async findById(id: string, db: DbClient = prisma) {
    return db.resourceCategory.findUnique({ where: { id }, select: categorySelect });
  },

  async findByName(normalizedName: string, excludeId?: string, db: DbClient = prisma) {
    return db.resourceCategory.findFirst({
      where: {
        normalizedName,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true, name: true },
    });
  },

  async countResources(categoryId: string, db: DbClient = prisma): Promise<number> {
    return db.resource.count({ where: { categoryId } });
  },
};

import type { Prisma } from '@prisma/client';
import { userSummarySelect } from '../users/users.select.js';

export const resourceSelect = {
  id: true,
  name: true,
  description: true,
  categoryId: true,
  location: true,
  capacity: true,
  attributes: true,
  isActive: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  category: {
    select: {
      id: true,
      name: true,
    },
  },
  managers: {
    select: {
      userId: true,
      assignedAt: true,
      user: { select: userSummarySelect },
    },
    orderBy: { assignedAt: 'asc' },
  },
} satisfies Prisma.ResourceSelect;

export type ResourceRecord = Prisma.ResourceGetPayload<{ select: typeof resourceSelect }>;

export function presentResource(resource: ResourceRecord) {
  const { managers, deletedAt, ...rest } = resource;

  return {
    ...rest,
    isArchived: deletedAt !== null,
    deletedAt,
    managers: [...managers]
      .sort((left, right) => left.assignedAt.getTime() - right.assignedAt.getTime())
      .map((manager) => ({
        ...manager.user,
        assignedAt: manager.assignedAt,
      })),
  };
}

export type ResourceView = ReturnType<typeof presentResource>;

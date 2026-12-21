import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import type { AuthenticatedUser } from '../../types/auth.js';
import { categoriesRepository } from '../categories/categories.repository.js';
import { presentResource, resourceSelect, type ResourceRecord } from './resources.select.js';
import { resourcesRepository } from './resources.repository.js';
import type {
  CreateResourceInput,
  ListResourcesQuery,
  UpdateResourceInput,
} from './resources.validators.js';

function canManage(actor: AuthenticatedUser, resource: ResourceRecord): boolean {
  if (actor.role === 'ADMIN') return true;
  return (
    actor.role === 'RESOURCE_MANAGER' &&
    resource.managers.some((manager) => manager.userId === actor.id)
  );
}

async function ensureCategoryExists(categoryId: string, db: DbClient = prisma): Promise<void> {
  const category = await categoriesRepository.findById(categoryId, db);
  if (!category) {
    throw new ValidationError('Указанная категория не существует', [
      { path: 'categoryId', message: 'Категория не найдена' },
    ]);
  }
}

async function validateManagerIds(managerIds: string[], db: DbClient = prisma): Promise<string[]> {
  const uniqueIds = [...new Set(managerIds)];
  if (uniqueIds.length === 0) return [];

  const validManagers = await resourcesRepository.findActiveManagers(uniqueIds, db);
  const validIds = new Set(validManagers.map((manager) => manager.id));
  const invalidIds = uniqueIds.filter((id) => !validIds.has(id));

  if (invalidIds.length > 0) {
    throw new ValidationError(
      'Ответственными можно назначать только активных пользователей с ролью RESOURCE_MANAGER',
      [
        {
          path: 'managerIds',
          message: `Недопустимые идентификаторы: ${invalidIds.join(', ')}`,
        },
      ],
    );
  }

  return uniqueIds;
}

function attributesToJson(attributes: Record<string, unknown>): Prisma.InputJsonValue {
  return attributes as Prisma.InputJsonValue;
}

export const resourcesService = {
  async list(actor: AuthenticatedUser, query: ListResourcesQuery) {
    if (query.includeDeleted && actor.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Просматривать архивные ресурсы может только администратор',
        'FORBIDDEN',
      );
    }

    const { items, total } = await resourcesRepository.list(query, query.includeDeleted);
    return {
      items: items.map(presentResource),
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async getById(id: string) {
    const resource = await resourcesRepository.findById(id);
    if (!resource) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');
    return presentResource(resource);
  },

  async create(actor: AuthenticatedUser, input: CreateResourceInput) {
    await ensureCategoryExists(input.categoryId);

    let managerIds: string[];
    if (actor.role === 'ADMIN') {
      managerIds = await validateManagerIds(input.managerIds ?? []);
    } else {
      if (input.managerIds !== undefined) {
        throw new ForbiddenError('Назначать ответственных может только администратор', 'FORBIDDEN');
      }
      managerIds = [actor.id];
    }

    const resource = await prisma.resource.create({
      data: {
        name: input.name,
        description: input.description,
        categoryId: input.categoryId,
        location: input.location ?? null,
        capacity: input.capacity ?? null,
        attributes: attributesToJson(input.attributes),
        isActive: input.isActive,
        createdById: actor.id,
        managers: {
          create: managerIds.map((userId) => ({ userId })),
        },
      },
      select: resourceSelect,
    });

    return presentResource(resource);
  },

  async update(actor: AuthenticatedUser, id: string, input: UpdateResourceInput) {
    const current = await resourcesRepository.findById(id);
    if (!current) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');
    if (!canManage(actor, current)) {
      throw new ForbiddenError('Вы не являетесь ответственным за этот ресурс', 'FORBIDDEN');
    }
    if (input.managerIds !== undefined && actor.role !== 'ADMIN') {
      throw new ForbiddenError('Назначать ответственных может только администратор', 'FORBIDDEN');
    }
    if (input.categoryId !== undefined) {
      await ensureCategoryExists(input.categoryId);
    }

    const managerIds =
      input.managerIds !== undefined ? await validateManagerIds(input.managerIds) : undefined;

    const data: Prisma.ResourceUncheckedUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) data.description = input.description;
    if (input.categoryId !== undefined) data.categoryId = input.categoryId;
    if (input.location !== undefined) data.location = input.location;
    if (input.capacity !== undefined) data.capacity = input.capacity;
    if (input.attributes !== undefined) data.attributes = attributesToJson(input.attributes);
    if (input.isActive !== undefined) data.isActive = input.isActive;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.resource.update({ where: { id }, data });

      if (managerIds !== undefined) {
        await tx.resourceManager.deleteMany({ where: { resourceId: id } });
        if (managerIds.length > 0) {
          await tx.resourceManager.createMany({
            data: managerIds.map((userId) => ({ resourceId: id, userId })),
          });
        }
      }

      return tx.resource.findUniqueOrThrow({ where: { id }, select: resourceSelect });
    });

    return presentResource(updated);
  },

  async setManagers(id: string, managerIds: string[]) {
    const current = await resourcesRepository.findById(id);
    if (!current) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');

    const validManagerIds = await validateManagerIds(managerIds);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.resourceManager.deleteMany({ where: { resourceId: id } });
      if (validManagerIds.length > 0) {
        await tx.resourceManager.createMany({
          data: validManagerIds.map((userId) => ({ resourceId: id, userId })),
        });
      }
      return tx.resource.findUniqueOrThrow({ where: { id }, select: resourceSelect });
    });

    return presentResource(updated);
  },

  async delete(actor: AuthenticatedUser, id: string): Promise<void> {
    const current = await resourcesRepository.findById(id);
    if (!current) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');
    if (!canManage(actor, current)) {
      throw new ForbiddenError('Вы не являетесь ответственным за этот ресурс', 'FORBIDDEN');
    }

    await prisma.$transaction(async (tx) => {
      const locked = await resourcesRepository.lockForBooking(tx, id);
      if (!locked) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');

      const activeBookings = await tx.booking.count({
        where: { resourceId: id, status: 'ACTIVE', endAt: { gt: new Date() } },
      });
      if (activeBookings > 0) {
        throw new ConflictError(
          'Нельзя удалить ресурс с активными или предстоящими бронированиями. Сначала отмените их.',
          'RESOURCE_HAS_ACTIVE_BOOKINGS',
        );
      }

      await tx.resource.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
      });
    });
  },
};

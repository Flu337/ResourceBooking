import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { normalizeEmail } from '../../utils/format.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import type { AuthenticatedUser } from '../../types/auth.js';
import { usersRepository } from './users.repository.js';
import type {
  ChangePasswordInput,
  DirectoryQuery,
  ListUsersQuery,
  UpdateMeInput,
  UpdateUserAdminInput,
} from './users.validators.js';

function buildProfileData(input: UpdateMeInput | UpdateUserAdminInput) {
  const data: Prisma.UserUncheckedUpdateInput = {};
  if (input.email !== undefined) data.email = normalizeEmail(input.email);
  if (input.firstName !== undefined) data.firstName = input.firstName;
  if (input.lastName !== undefined) data.lastName = input.lastName;
  if (input.middleName !== undefined) data.middleName = input.middleName;
  if (input.position !== undefined) data.position = input.position;
  if (input.department !== undefined) data.department = input.department;
  if (input.phone !== undefined) data.phone = input.phone;
  return data;
}

export const usersService = {
  async getMe(userId: string) {
    const user = await usersRepository.findById(userId);
    if (!user) throw new NotFoundError('Пользователь не найден', 'USER_NOT_FOUND');
    return user;
  },

  async updateMe(userId: string, input: UpdateMeInput) {
    const user = await usersRepository.findById(userId);
    if (!user) throw new NotFoundError('Пользователь не найден', 'USER_NOT_FOUND');

    if (input.email && input.email !== user.email) {
      const existing = await usersRepository.findByEmailWithPassword(input.email);
      if (existing && existing.id !== userId) {
        throw new ConflictError(
          'Пользователь с таким email уже существует',
          'EMAIL_ALREADY_EXISTS',
        );
      }
    }

    return prisma.user.update({
      where: { id: userId },
      data: buildProfileData(input),
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        middleName: true,
        position: true,
        department: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  },

  async changePassword(
    userId: string,
    currentSessionId: string,
    input: ChangePasswordInput,
  ): Promise<void> {
    const user = await usersRepository.findAuthById(userId);
    if (!user) throw new NotFoundError('Пользователь не найден', 'USER_NOT_FOUND');

    const matches = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!matches) {
      throw new BadRequestError('Текущий пароль указан неверно', 'INVALID_CURRENT_PASSWORD');
    }
    if (await verifyPassword(input.newPassword, user.passwordHash)) {
      throw new ValidationError('Новый пароль должен отличаться от текущего', [
        { path: 'newPassword', message: 'Пароль совпадает с текущим' },
      ]);
    }

    const passwordHash = await hashPassword(input.newPassword);
    const now = new Date();

    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      prisma.session.updateMany({
        where: { userId, revokedAt: null, id: { not: currentSessionId } },
        data: { revokedAt: now },
      }),
    ]);
  },

  async list(query: ListUsersQuery) {
    const { items, total } = await usersRepository.list(query);
    return {
      items,
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async directory(query: DirectoryQuery) {
    const { items, total } = await usersRepository.directory(query);
    return {
      items,
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async getById(id: string) {
    const user = await usersRepository.findById(id);
    if (!user) throw new NotFoundError('Пользователь не найден', 'USER_NOT_FOUND');
    return user;
  },

  async updateByAdmin(actor: AuthenticatedUser, targetId: string, input: UpdateUserAdminInput) {
    return prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: targetId, deletedAt: null },
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
        },
      });

      if (!target) throw new NotFoundError('Пользователь не найден', 'USER_NOT_FOUND');

      if (input.email && input.email !== target.email) {
        const existing = await tx.user.findUnique({
          where: { email: input.email },
          select: { id: true },
        });
        if (existing && existing.id !== targetId) {
          throw new ConflictError(
            'Пользователь с таким email уже существует',
            'EMAIL_ALREADY_EXISTS',
          );
        }
      }

      const nextRole = input.role ?? target.role;
      const nextIsActive = input.isActive ?? target.isActive;
      const losesAdminAccess =
        target.role === 'ADMIN' && target.isActive && (nextRole !== 'ADMIN' || !nextIsActive);

      if (losesAdminAccess) {
        if (targetId === actor.id) {
          throw new ConflictError(
            'Нельзя деактивировать или понизить собственную учётную запись администратора',
            'CANNOT_MODIFY_SELF_ADMIN',
          );
        }
        const otherAdmins = await usersRepository.countOtherActiveAdmins(targetId, tx);
        if (otherAdmins === 0) {
          throw new ConflictError(
            'В системе должен остаться хотя бы один активный администратор',
            'LAST_ADMIN_PROTECTION',
          );
        }
      }

      const data: Prisma.UserUncheckedUpdateInput = {
        ...buildProfileData(input),
      };
      if (input.role !== undefined) data.role = input.role;
      if (input.isActive !== undefined) data.isActive = input.isActive;

      const updated = await tx.user.update({
        where: { id: targetId },
        data,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          middleName: true,
          position: true,
          department: true,
          phone: true,
          role: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (!nextIsActive || nextRole !== 'RESOURCE_MANAGER') {
        await tx.resourceManager.deleteMany({ where: { userId: targetId } });
      }
      if (!nextIsActive) {
        await tx.session.updateMany({
          where: { userId: targetId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return updated;
    });
  },

  async deleteByAdmin(actor: AuthenticatedUser, targetId: string): Promise<void> {
    if (targetId === actor.id) {
      throw new ConflictError('Нельзя удалить собственную учётную запись', 'CANNOT_DELETE_SELF');
    }

    await prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: targetId, deletedAt: null },
        select: { id: true, role: true, isActive: true },
      });
      if (!target) throw new NotFoundError('Пользователь не найден', 'USER_NOT_FOUND');

      if (target.role === 'ADMIN' && target.isActive) {
        const otherAdmins = await usersRepository.countOtherActiveAdmins(targetId, tx);
        if (otherAdmins === 0) {
          throw new ConflictError(
            'В системе должен остаться хотя бы один активный администратор',
            'LAST_ADMIN_PROTECTION',
          );
        }
      }

      const now = new Date();
      if (await usersRepository.hasUpcomingBookings(targetId, now, tx)) {
        throw new ConflictError(
          'У пользователя есть предстоящие бронирования. Сначала отмените их или исключите пользователя из числа участников.',
          'USER_HAS_ACTIVE_BOOKINGS',
        );
      }

      await tx.user.update({
        where: { id: targetId },
        data: { isActive: false, deletedAt: now },
      });
      await tx.session.updateMany({
        where: { userId: targetId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.resourceManager.deleteMany({ where: { userId: targetId } });
    });
  },
};

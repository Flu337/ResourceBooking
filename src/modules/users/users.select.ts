import type { Prisma } from '@prisma/client';

export const userSummarySelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  position: true,
} satisfies Prisma.UserSelect;

export const userDirectorySelect = {
  id: true,
  firstName: true,
  lastName: true,
  middleName: true,
  position: true,
  department: true,
} satisfies Prisma.UserSelect;

export const userPublicSelect = {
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
} satisfies Prisma.UserSelect;

export type UserSummary = Prisma.UserGetPayload<{ select: typeof userSummarySelect }>;
export type UserDirectoryEntry = Prisma.UserGetPayload<{ select: typeof userDirectorySelect }>;
export type UserPublic = Prisma.UserGetPayload<{ select: typeof userPublicSelect }>;

import { prisma } from '../../src/lib/prisma.js';

export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "notifications", "booking_participants", "bookings", "resource_managers", "resources", "resource_categories", "sessions", "users" RESTART IDENTITY CASCADE',
  );
}

export async function closeDatabase(): Promise<void> {
  await prisma.$disconnect();
}

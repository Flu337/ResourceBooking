import { PrismaClient, type Prisma } from '@prisma/client';
import { env } from '../config/env.js';

export const prisma = new PrismaClient({
  datasources: {
    db: {
      url: env.DATABASE_URL,
    },
  },
});

export type DbClient = PrismaClient | Prisma.TransactionClient;

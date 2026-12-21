import 'dotenv/config';
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';

const seedEnvSchema = z.object({
  ADMIN_EMAIL: z.string().trim().email('ADMIN_EMAIL должен быть корректным email'),
  ADMIN_PASSWORD: z
    .string()
    .min(8, 'ADMIN_PASSWORD должен содержать минимум 8 символов')
    .max(72, 'ADMIN_PASSWORD не должен превышать 72 символа'),
  ADMIN_FIRST_NAME: z.string().trim().min(1).max(100).default('System'),
  ADMIN_LAST_NAME: z.string().trim().min(1).max(100).default('Administrator'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
});

const parsed = seedEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    'Не удалось создать администратора. Проверьте переменные окружения:\n' +
      parsed.error.issues
        .map((issue) => `- ${issue.path.join('.') || 'env'}: ${issue.message}`)
        .join('\n'),
  );
  process.exit(1);
}

const values = parsed.data;
const email = values.ADMIN_EMAIL.toLowerCase();
const prisma = new PrismaClient();

try {
  const passwordHash = await bcrypt.hash(values.ADMIN_PASSWORD, values.BCRYPT_ROUNDS);
  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      firstName: values.ADMIN_FIRST_NAME,
      lastName: values.ADMIN_LAST_NAME,
      role: 'ADMIN',
      isActive: true,
      deletedAt: null,
    },
    create: {
      email,
      passwordHash,
      firstName: values.ADMIN_FIRST_NAME,
      lastName: values.ADMIN_LAST_NAME,
      role: 'ADMIN',
      isActive: true,
    },
    select: { id: true, email: true, role: true },
  });

  console.log(`Администратор готов: ${admin.email} (${admin.role}), id=${admin.id}`);
} finally {
  await prisma.$disconnect();
}

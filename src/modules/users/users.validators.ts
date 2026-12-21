import { z } from 'zod';
import { normalizeEmail, normalizeName } from '../../utils/format.js';
import {
  booleanQuerySchema,
  optionalTrimmedString,
  paginationQuerySchema,
  sortOrderSchema,
  uuidSchema,
} from '../../utils/validation.js';

export const emailSchema = z
  .string()
  .trim()
  .email('Некорректный email')
  .max(254, 'Email не должен превышать 254 символа')
  .transform(normalizeEmail);

export const newPasswordSchema = z
  .string()
  .min(8, 'Пароль должен содержать минимум 8 символов')
  .max(72, 'Пароль не должен превышать 72 символа')
  .regex(/[A-Za-zА-Яа-я]/, 'Пароль должен содержать хотя бы одну букву')
  .regex(/\d/, 'Пароль должен содержать хотя бы одну цифру');

export const phoneSchema = z
  .string()
  .trim()
  .max(30, 'Телефон не должен превышать 30 символов')
  .regex(/^[0-9+()\-\s]{5,30}$/, 'Некорректный формат телефона')
  .nullable()
  .optional();

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Имя не должно быть пустым')
  .max(100, 'Допустимо не более 100 символов')
  .transform(normalizeName);

export const updateMeSchema = z
  .object({
    email: emailSchema.optional(),
    firstName: nameSchema.optional(),
    lastName: nameSchema.optional(),
    middleName: optionalTrimmedString(100),
    position: optionalTrimmedString(150),
    department: optionalTrimmedString(150),
    phone: phoneSchema,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Укажите хотя бы одно поле для изменения',
  });

export const updateUserAdminSchema = z
  .object({
    email: emailSchema.optional(),
    firstName: nameSchema.optional(),
    lastName: nameSchema.optional(),
    middleName: optionalTrimmedString(100),
    position: optionalTrimmedString(150),
    department: optionalTrimmedString(150),
    phone: phoneSchema,
    role: z.enum(['USER', 'ADMIN', 'RESOURCE_MANAGER']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Укажите хотя бы одно поле для изменения',
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Укажите текущий пароль').max(72),
    newPassword: newPasswordSchema,
  })
  .strict();

export const listUsersQuerySchema = paginationQuerySchema
  .extend({
    role: z.enum(['USER', 'ADMIN', 'RESOURCE_MANAGER']).optional(),
    isActive: booleanQuerySchema.optional(),
    includeDeleted: booleanQuerySchema.default('false'),
    search: z.string().trim().min(1).max(100).optional(),
    sortBy: z.enum(['createdAt', 'lastName', 'email', 'role']).default('createdAt'),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .strict();

export const directoryQuerySchema = paginationQuerySchema
  .extend({
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const userIdParamSchema = z.object({
  id: uuidSchema,
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type UpdateUserAdminInput = z.infer<typeof updateUserAdminSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;

import { z } from 'zod';
import { normalizeName } from '../../utils/format.js';
import {
  optionalTrimmedString,
  paginationQuerySchema,
  sortOrderSchema,
  uuidSchema,
} from '../../utils/validation.js';

const categoryNameSchema = z
  .string()
  .trim()
  .min(2, 'Название категории должно содержать минимум 2 символа')
  .max(100, 'Название категории не должно превышать 100 символов')
  .transform(normalizeName);

export const createCategorySchema = z
  .object({
    name: categoryNameSchema,
    description: optionalTrimmedString(500),
  })
  .strict();

export const updateCategorySchema = z
  .object({
    name: categoryNameSchema.optional(),
    description: optionalTrimmedString(500),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Укажите хотя бы одно поле для изменения',
  });

export const listCategoriesQuerySchema = paginationQuerySchema
  .extend({
    search: z.string().trim().min(1).max(100).optional(),
    sortBy: z.enum(['name', 'createdAt']).default('name'),
    sortOrder: sortOrderSchema.default('asc'),
  })
  .strict();

export const categoryIdParamSchema = z.object({
  id: uuidSchema,
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type ListCategoriesQuery = z.infer<typeof listCategoriesQuerySchema>;

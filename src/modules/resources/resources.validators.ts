import { z } from 'zod';
import { normalizeName } from '../../utils/format.js';
import {
  booleanQuerySchema,
  optionalTrimmedString,
  paginationQuerySchema,
  sortOrderSchema,
  uuidSchema,
} from '../../utils/validation.js';

const attributesSchema = z
  .record(z.unknown())
  .refine((value) => JSON.stringify(value).length <= 20_000, {
    message: 'Характеристики не должны превышать 20 000 символов в JSON',
  });

const resourceFields = {
  name: z
    .string()
    .trim()
    .min(2, 'Название ресурса должно содержать минимум 2 символа')
    .max(150, 'Название ресурса не должно превышать 150 символов')
    .transform(normalizeName),
  description: z
    .string()
    .trim()
    .min(1, 'Описание не должно быть пустым')
    .max(5_000, 'Описание не должно превышать 5000 символов'),
  categoryId: uuidSchema,
  location: optionalTrimmedString(200),
  capacity: z
    .number()
    .int('Вместимость должна быть целым числом')
    .min(1, 'Вместимость должна быть положительной')
    .max(1_000_000, 'Слишком большая вместимость')
    .nullable()
    .optional(),
  attributes: attributesSchema,
  isActive: z.boolean(),
  managerIds: z
    .array(uuidSchema)
    .max(50, 'Для одного ресурса допустимо не более 50 ответственных')
    .optional(),
};

export const createResourceSchema = z
  .object({
    ...resourceFields,
    attributes: attributesSchema.default({}),
    isActive: resourceFields.isActive.default(true),
  })
  .strict();

export const updateResourceSchema = z
  .object({
    name: resourceFields.name.optional(),
    description: resourceFields.description.optional(),
    categoryId: resourceFields.categoryId.optional(),
    location: resourceFields.location,
    capacity: resourceFields.capacity,
    attributes: attributesSchema.optional(),
    isActive: resourceFields.isActive.optional(),
    managerIds: resourceFields.managerIds,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Укажите хотя бы одно поле для изменения',
  });

export const setResourceManagersSchema = z
  .object({
    managerIds: z
      .array(uuidSchema)
      .max(50, 'Для одного ресурса допустимо не более 50 ответственных'),
  })
  .strict();

export const resourceIdParamSchema = z.object({
  id: uuidSchema,
});

export const listResourcesQuerySchema = paginationQuerySchema
  .extend({
    categoryId: uuidSchema.optional(),
    isActive: booleanQuerySchema.optional(),
    search: z.string().trim().min(1).max(150).optional(),
    location: z.string().trim().min(1).max(200).optional(),
    capacityMin: z.coerce.number().int().min(1).optional(),
    capacityMax: z.coerce.number().int().min(1).optional(),
    managerId: uuidSchema.optional(),
    includeDeleted: booleanQuerySchema.default('false'),
    sortBy: z.enum(['name', 'createdAt', 'updatedAt', 'capacity']).default('name'),
    sortOrder: sortOrderSchema.default('asc'),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.capacityMin !== undefined &&
      value.capacityMax !== undefined &&
      value.capacityMin > value.capacityMax
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['capacityMax'],
        message: 'capacityMax должен быть не меньше capacityMin',
      });
    }
  });

export type CreateResourceInput = z.infer<typeof createResourceSchema>;
export type UpdateResourceInput = z.infer<typeof updateResourceSchema>;
export type SetResourceManagersInput = z.infer<typeof setResourceManagersSchema>;
export type ListResourcesQuery = z.infer<typeof listResourcesQuerySchema>;

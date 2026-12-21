import { z } from 'zod';
import { emailSchema, newPasswordSchema, phoneSchema } from '../users/users.validators.js';
import { optionalTrimmedString } from '../../utils/validation.js';
import { normalizeName } from '../../utils/format.js';

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Имя не должно быть пустым')
  .max(100, 'Допустимо не более 100 символов')
  .transform(normalizeName);

export const registerSchema = z
  .object({
    email: emailSchema,
    password: newPasswordSchema,
    firstName: nameSchema,
    lastName: nameSchema,
    middleName: optionalTrimmedString(100),
    position: optionalTrimmedString(150),
    department: optionalTrimmedString(150),
    phone: phoneSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Укажите пароль').max(72, 'Пароль не должен превышать 72 символа'),
  })
  .strict();

export const refreshTokenSchema = z
  .object({
    refreshToken: z.string().min(20, 'Некорректный refresh-токен').max(4096),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

import { prisma } from '../../lib/prisma.js';
import { normalizeCategoryName } from '../../utils/format.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { categoriesRepository, categorySelect, presentCategory } from './categories.repository.js';
import type {
  CreateCategoryInput,
  ListCategoriesQuery,
  UpdateCategoryInput,
} from './categories.validators.js';

export const categoriesService = {
  async list(query: ListCategoriesQuery) {
    const { items, total } = await categoriesRepository.list(query);
    return {
      items: items.map(presentCategory),
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async getById(id: string) {
    const category = await categoriesRepository.findById(id);
    if (!category) throw new NotFoundError('Категория не найдена', 'CATEGORY_NOT_FOUND');
    return presentCategory(category);
  },

  async create(actorId: string, input: CreateCategoryInput) {
    const normalizedName = normalizeCategoryName(input.name);
    const existing = await categoriesRepository.findByName(normalizedName);
    if (existing) {
      throw new ConflictError(
        'Категория с таким названием уже существует',
        'CATEGORY_ALREADY_EXISTS',
      );
    }

    const category = await prisma.resourceCategory.create({
      data: {
        name: input.name,
        normalizedName,
        description: input.description ?? null,
        createdById: actorId,
      },
      select: categorySelect,
    });

    return presentCategory(category);
  },

  async update(id: string, input: UpdateCategoryInput) {
    const current = await categoriesRepository.findById(id);
    if (!current) throw new NotFoundError('Категория не найдена', 'CATEGORY_NOT_FOUND');

    const data: { name?: string; normalizedName?: string; description?: string | null } = {};
    if (input.name !== undefined) {
      const normalizedName = normalizeCategoryName(input.name);
      const existing = await categoriesRepository.findByName(normalizedName, id);
      if (existing) {
        throw new ConflictError(
          'Категория с таким названием уже существует',
          'CATEGORY_ALREADY_EXISTS',
        );
      }
      data.name = input.name;
      data.normalizedName = normalizedName;
    }
    if (input.description !== undefined) {
      data.description = input.description;
    }

    const category = await prisma.resourceCategory.update({
      where: { id },
      data,
      select: categorySelect,
    });
    return presentCategory(category);
  },

  async delete(id: string): Promise<void> {
    const current = await categoriesRepository.findById(id);
    if (!current) throw new NotFoundError('Категория не найдена', 'CATEGORY_NOT_FOUND');

    const resourcesCount = await categoriesRepository.countResources(id);
    if (resourcesCount > 0) {
      throw new ConflictError(
        'Нельзя удалить категорию, пока в ней есть ресурсы (включая архивные). Сначала переместите или удалите их.',
        'CATEGORY_IN_USE',
      );
    }

    await prisma.resourceCategory.delete({ where: { id } });
  },
};

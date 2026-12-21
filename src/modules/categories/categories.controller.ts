import type { Request, Response } from 'express';
import { requireUser } from '../../middlewares/authorize.js';
import { getValidated } from '../../middlewares/validate.js';
import { sendNoContent, sendSuccess } from '../../utils/http.js';
import { categoriesService } from './categories.service.js';
import type {
  CreateCategoryInput,
  ListCategoriesQuery,
  UpdateCategoryInput,
} from './categories.validators.js';

export const categoriesController = {
  async list(req: Request, res: Response): Promise<void> {
    const query = getValidated<ListCategoriesQuery>(req, 'query');
    const result = await categoriesService.list(query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async getById(req: Request, res: Response): Promise<void> {
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await categoriesService.getById(id));
  },

  async create(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const input = getValidated<CreateCategoryInput>(req, 'body');
    sendSuccess(res, await categoriesService.create(actor.id, input), 201);
  },

  async update(req: Request, res: Response): Promise<void> {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<UpdateCategoryInput>(req, 'body');
    sendSuccess(res, await categoriesService.update(id, input));
  },

  async delete(req: Request, res: Response): Promise<void> {
    const { id } = getValidated<{ id: string }>(req, 'params');
    await categoriesService.delete(id);
    sendNoContent(res);
  },
};

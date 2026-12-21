import type { Request, Response } from 'express';
import { requireUser } from '../../middlewares/authorize.js';
import { getValidated } from '../../middlewares/validate.js';
import { sendNoContent, sendSuccess } from '../../utils/http.js';
import { resourcesService } from './resources.service.js';
import type {
  CreateResourceInput,
  ListResourcesQuery,
  SetResourceManagersInput,
  UpdateResourceInput,
} from './resources.validators.js';

export const resourcesController = {
  async list(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const query = getValidated<ListResourcesQuery>(req, 'query');
    const result = await resourcesService.list(actor, query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async getById(req: Request, res: Response): Promise<void> {
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await resourcesService.getById(id));
  },

  async create(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const input = getValidated<CreateResourceInput>(req, 'body');
    sendSuccess(res, await resourcesService.create(actor, input), 201);
  },

  async update(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<UpdateResourceInput>(req, 'body');
    sendSuccess(res, await resourcesService.update(actor, id, input));
  },

  async setManagers(req: Request, res: Response): Promise<void> {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<SetResourceManagersInput>(req, 'body');
    sendSuccess(res, await resourcesService.setManagers(id, input.managerIds));
  },

  async delete(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    await resourcesService.delete(actor, id);
    sendNoContent(res);
  },
};

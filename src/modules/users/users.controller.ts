import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.js';
import { requireUser } from '../../middlewares/authorize.js';
import { sendNoContent, sendSuccess } from '../../utils/http.js';
import { usersService } from './users.service.js';
import type {
  ChangePasswordInput,
  DirectoryQuery,
  ListUsersQuery,
  UpdateMeInput,
  UpdateUserAdminInput,
} from './users.validators.js';

export const usersController = {
  async getMe(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    sendSuccess(res, await usersService.getMe(actor.id));
  },

  async updateMe(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const input = getValidated<UpdateMeInput>(req, 'body');
    sendSuccess(res, await usersService.updateMe(actor.id, input));
  },

  async changePassword(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const input = getValidated<ChangePasswordInput>(req, 'body');
    await usersService.changePassword(actor.id, actor.sessionId, input);
    sendNoContent(res);
  },

  async directory(req: Request, res: Response): Promise<void> {
    const query = getValidated<DirectoryQuery>(req, 'query');
    const result = await usersService.directory(query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async list(req: Request, res: Response): Promise<void> {
    const query = getValidated<ListUsersQuery>(req, 'query');
    const result = await usersService.list(query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async getById(req: Request, res: Response): Promise<void> {
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await usersService.getById(id));
  },

  async updateByAdmin(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<UpdateUserAdminInput>(req, 'body');
    sendSuccess(res, await usersService.updateByAdmin(actor, id, input));
  },

  async deleteByAdmin(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    await usersService.deleteByAdmin(actor, id);
    sendNoContent(res);
  },
};

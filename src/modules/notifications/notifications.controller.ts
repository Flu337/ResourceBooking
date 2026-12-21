import type { Request, Response } from 'express';
import { requireUser } from '../../middlewares/authorize.js';
import { getValidated } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/http.js';
import { notificationsService } from './notifications.service.js';
import type { ListNotificationsQuery } from './notifications.validators.js';

export const notificationsController = {
  async list(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const query = getValidated<ListNotificationsQuery>(req, 'query');
    const result = await notificationsService.list(actor.id, query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async unreadCount(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    sendSuccess(res, await notificationsService.unreadCount(actor.id));
  },

  async markRead(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await notificationsService.markRead(actor.id, id));
  },

  async markAllRead(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    sendSuccess(res, await notificationsService.markAllRead(actor.id));
  },
};

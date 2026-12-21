import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.js';
import { requireUser } from '../../middlewares/authorize.js';
import { truncate } from '../../utils/format.js';
import { sendNoContent, sendSuccess } from '../../utils/http.js';
import { authService, type SessionContext } from './auth.service.js';
import type { LoginInput, RefreshTokenInput, RegisterInput } from './auth.validators.js';

function getSessionContext(req: Request): SessionContext {
  const userAgent = req.headers['user-agent'];
  return {
    ipAddress: truncate(req.ip, 64),
    userAgent: truncate(typeof userAgent === 'string' ? userAgent : undefined, 512),
  };
}

export const authController = {
  async register(req: Request, res: Response): Promise<void> {
    const input = getValidated<RegisterInput>(req, 'body');
    const result = await authService.register(input, getSessionContext(req));
    sendSuccess(res, result, 201);
  },

  async login(req: Request, res: Response): Promise<void> {
    const input = getValidated<LoginInput>(req, 'body');
    const result = await authService.login(input, getSessionContext(req));
    sendSuccess(res, result);
  },

  async refresh(req: Request, res: Response): Promise<void> {
    const input = getValidated<RefreshTokenInput>(req, 'body');
    sendSuccess(res, await authService.refresh(input.refreshToken));
  },

  async logout(req: Request, res: Response): Promise<void> {
    const input = getValidated<RefreshTokenInput>(req, 'body');
    await authService.logout(input.refreshToken);
    sendNoContent(res);
  },

  async logoutAll(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    await authService.logoutAll(actor.id);
    sendNoContent(res);
  },
};

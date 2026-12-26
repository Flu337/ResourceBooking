import type { Request, Response } from 'express';
import { requireUser } from '../../middlewares/authorize.js';
import { getValidated } from '../../middlewares/validate.js';
import { sendNoContent, sendSuccess } from '../../utils/http.js';
import { bookingsService } from './bookings.service.js';
import type {
  AddParticipantInput,
  CancelBookingInput,
  CreateBookingInput,
  HistoryBookingsQuery,
  ListBookingsQuery,
  UpcomingBookingsQuery,
  UpdateBookingInput,
} from './bookings.validators.js';

export const bookingsController = {
  async list(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const query = getValidated<ListBookingsQuery>(req, 'query');
    const result = await bookingsService.list(actor, query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async upcoming(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const query = getValidated<UpcomingBookingsQuery>(req, 'query');
    const result = await bookingsService.upcoming(actor, query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async history(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const query = getValidated<HistoryBookingsQuery>(req, 'query');
    const result = await bookingsService.history(actor, query);
    sendSuccess(res, result.items, 200, result.meta);
  },

  async create(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const input = getValidated<CreateBookingInput>(req, 'body');
    sendSuccess(res, await bookingsService.create(actor, input), 201);
  },

  async getById(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await bookingsService.getById(actor, id));
  },

  async getCalendarFile(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const file = await bookingsService.getCalendarFile(actor, id);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(file.content);
  },

  async update(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<UpdateBookingInput>(req, 'body');
    sendSuccess(res, await bookingsService.update(actor, id, input));
  },

  async cancel(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<CancelBookingInput>(req, 'body');
    sendSuccess(res, await bookingsService.cancel(actor, id, input));
  },

  async getParticipants(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await bookingsService.getParticipants(actor, id));
  },

  async addParticipant(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const input = getValidated<AddParticipantInput>(req, 'body');
    sendSuccess(res, await bookingsService.addParticipant(actor, id, input), 201);
  },

  async removeParticipant(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { id, userId } = getValidated<{ id: string; userId: string }>(req, 'params');
    await bookingsService.removeParticipant(actor, id, userId);
    sendNoContent(res);
  },
};

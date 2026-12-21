import type { Request, Response } from 'express';
import { requireUser } from '../../middlewares/authorize.js';
import { getValidated } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/http.js';
import { calendarService } from './calendar.service.js';
import type { CalendarQuery, CalendarRangeQuery } from './calendar.validators.js';

export const calendarController = {
  async getCalendar(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const query = getValidated<CalendarQuery>(req, 'query');
    sendSuccess(res, await calendarService.getCalendar(actor, query));
  },

  async getResourceSchedule(req: Request, res: Response): Promise<void> {
    const actor = requireUser(req);
    const { resourceId } = getValidated<{ resourceId: string }>(req, 'params');
    const range = getValidated<CalendarRangeQuery>(req, 'query');
    sendSuccess(res, await calendarService.getResourceSchedule(actor, resourceId, range));
  },

  async getAvailability(req: Request, res: Response): Promise<void> {
    const { resourceId } = getValidated<{ resourceId: string }>(req, 'params');
    const range = getValidated<CalendarRangeQuery>(req, 'query');
    sendSuccess(res, await calendarService.getAvailability(resourceId, range));
  },
};

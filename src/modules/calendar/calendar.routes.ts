import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { calendarController } from './calendar.controller.js';
import {
  calendarQuerySchema,
  calendarRangeQuerySchema,
  calendarResourceParamSchema,
} from './calendar.validators.js';

export const calendarRouter = Router();

calendarRouter.use(authenticate);

calendarRouter.get('/', validate({ query: calendarQuerySchema }), calendarController.getCalendar);
calendarRouter.get(
  '/resources/:resourceId/schedule',
  validate({ params: calendarResourceParamSchema, query: calendarRangeQuerySchema }),
  calendarController.getResourceSchedule,
);
calendarRouter.get(
  '/resources/:resourceId/availability',
  validate({ params: calendarResourceParamSchema, query: calendarRangeQuerySchema }),
  calendarController.getAvailability,
);

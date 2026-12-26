import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { bookingsController } from './bookings.controller.js';
import {
  addParticipantSchema,
  bookingIdParamSchema,
  cancelBookingSchema,
  createBookingSchema,
  historyBookingsQuerySchema,
  listBookingsQuerySchema,
  participantParamSchema,
  upcomingBookingsQuerySchema,
  updateBookingSchema,
} from './bookings.validators.js';

export const bookingsRouter = Router();

bookingsRouter.use(authenticate);

bookingsRouter.get('/', validate({ query: listBookingsQuerySchema }), bookingsController.list);
bookingsRouter.get(
  '/upcoming',
  validate({ query: upcomingBookingsQuerySchema }),
  bookingsController.upcoming,
);
bookingsRouter.get(
  '/history',
  validate({ query: historyBookingsQuerySchema }),
  bookingsController.history,
);

bookingsRouter.post('/', validate({ body: createBookingSchema }), bookingsController.create);
bookingsRouter.get('/:id', validate({ params: bookingIdParamSchema }), bookingsController.getById);
bookingsRouter.get(
  '/:id/calendar.ics',
  validate({ params: bookingIdParamSchema }),
  bookingsController.getCalendarFile,
);
bookingsRouter.patch(
  '/:id',
  validate({ params: bookingIdParamSchema, body: updateBookingSchema }),
  bookingsController.update,
);
bookingsRouter.delete(
  '/:id',
  validate({ params: bookingIdParamSchema, body: cancelBookingSchema }),
  bookingsController.cancel,
);

bookingsRouter.get(
  '/:id/participants',
  validate({ params: bookingIdParamSchema }),
  bookingsController.getParticipants,
);
bookingsRouter.post(
  '/:id/participants',
  validate({ params: bookingIdParamSchema, body: addParticipantSchema }),
  bookingsController.addParticipant,
);
bookingsRouter.delete(
  '/:id/participants/:userId',
  validate({ params: participantParamSchema }),
  bookingsController.removeParticipant,
);

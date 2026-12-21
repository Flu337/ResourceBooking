import { Router } from 'express';
import { authRateLimiter } from '../middlewares/rate-limit.js';
import { authRouter } from '../modules/auth/auth.routes.js';
import { bookingsRouter } from '../modules/bookings/bookings.routes.js';
import { calendarRouter } from '../modules/calendar/calendar.routes.js';
import { categoriesRouter } from '../modules/categories/categories.routes.js';
import { notificationsRouter } from '../modules/notifications/notifications.routes.js';
import { resourcesRouter } from '../modules/resources/resources.routes.js';
import { usersRouter } from '../modules/users/users.routes.js';

export const apiRouter = Router();

apiRouter.use('/auth', authRateLimiter, authRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/categories', categoriesRouter);
apiRouter.use('/resources', resourcesRouter);
apiRouter.use('/bookings', bookingsRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/calendar', calendarRouter);

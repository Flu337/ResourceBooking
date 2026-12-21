import { Router } from 'express';
import { authorize } from '../../middlewares/authorize.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { usersController } from './users.controller.js';
import {
  changePasswordSchema,
  directoryQuerySchema,
  listUsersQuerySchema,
  updateMeSchema,
  updateUserAdminSchema,
  userIdParamSchema,
} from './users.validators.js';

export const usersRouter = Router();

usersRouter.use(authenticate);

usersRouter.get('/me', usersController.getMe);
usersRouter.patch('/me', validate({ body: updateMeSchema }), usersController.updateMe);
usersRouter.patch(
  '/me/password',
  validate({ body: changePasswordSchema }),
  usersController.changePassword,
);
usersRouter.get('/directory', validate({ query: directoryQuerySchema }), usersController.directory);

usersRouter.get(
  '/',
  authorize('ADMIN'),
  validate({ query: listUsersQuerySchema }),
  usersController.list,
);
usersRouter.get(
  '/:id',
  authorize('ADMIN'),
  validate({ params: userIdParamSchema }),
  usersController.getById,
);
usersRouter.patch(
  '/:id',
  authorize('ADMIN'),
  validate({ params: userIdParamSchema, body: updateUserAdminSchema }),
  usersController.updateByAdmin,
);
usersRouter.delete(
  '/:id',
  authorize('ADMIN'),
  validate({ params: userIdParamSchema }),
  usersController.deleteByAdmin,
);

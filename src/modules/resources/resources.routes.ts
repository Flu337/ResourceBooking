import { Router } from 'express';
import { authorize } from '../../middlewares/authorize.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { resourcesController } from './resources.controller.js';
import {
  createResourceSchema,
  listResourcesQuerySchema,
  resourceIdParamSchema,
  setResourceManagersSchema,
  updateResourceSchema,
} from './resources.validators.js';

export const resourcesRouter = Router();

resourcesRouter.use(authenticate);

resourcesRouter.get('/', validate({ query: listResourcesQuerySchema }), resourcesController.list);
resourcesRouter.get(
  '/:id',
  validate({ params: resourceIdParamSchema }),
  resourcesController.getById,
);
resourcesRouter.post(
  '/',
  authorize('ADMIN', 'RESOURCE_MANAGER'),
  validate({ body: createResourceSchema }),
  resourcesController.create,
);
resourcesRouter.patch(
  '/:id',
  authorize('ADMIN', 'RESOURCE_MANAGER'),
  validate({ params: resourceIdParamSchema, body: updateResourceSchema }),
  resourcesController.update,
);
resourcesRouter.put(
  '/:id/managers',
  authorize('ADMIN'),
  validate({ params: resourceIdParamSchema, body: setResourceManagersSchema }),
  resourcesController.setManagers,
);
resourcesRouter.delete(
  '/:id',
  authorize('ADMIN', 'RESOURCE_MANAGER'),
  validate({ params: resourceIdParamSchema }),
  resourcesController.delete,
);

import { Router } from 'express';
import { authorize } from '../../middlewares/authorize.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { categoriesController } from './categories.controller.js';
import {
  categoryIdParamSchema,
  createCategorySchema,
  listCategoriesQuerySchema,
  updateCategorySchema,
} from './categories.validators.js';

export const categoriesRouter = Router();

categoriesRouter.use(authenticate);

categoriesRouter.get(
  '/',
  validate({ query: listCategoriesQuerySchema }),
  categoriesController.list,
);
categoriesRouter.get(
  '/:id',
  validate({ params: categoryIdParamSchema }),
  categoriesController.getById,
);
categoriesRouter.post(
  '/',
  authorize('ADMIN'),
  validate({ body: createCategorySchema }),
  categoriesController.create,
);
categoriesRouter.patch(
  '/:id',
  authorize('ADMIN'),
  validate({ params: categoryIdParamSchema, body: updateCategorySchema }),
  categoriesController.update,
);
categoriesRouter.delete(
  '/:id',
  authorize('ADMIN'),
  validate({ params: categoryIdParamSchema }),
  categoriesController.delete,
);

import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { notificationController } from './notification.controller.js';
import {
  listNotificationsValidation,
  notificationIdParamValidation,
} from './notification.validation.js';

export function createNotificationRoutes(controller = notificationController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/', validateRequest(listNotificationsValidation), controller.list);
  router.get('/unread-count', controller.unreadCount);
  router.patch(
    '/:notificationId/read',
    requireCsrf,
    validateRequest(notificationIdParamValidation),
    controller.markRead,
  );
  router.post('/read-all', requireCsrf, controller.markAllRead);

  return router;
}

export const notificationRoutes = createNotificationRoutes();

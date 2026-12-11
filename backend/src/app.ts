import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import { appConfig } from './config/app.config.js';
import { env } from './config/env.js';
import { compressionMiddleware } from './middleware/compression.middleware.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { notFoundMiddleware } from './middleware/notFound.middleware.js';
import { requestLogger } from './middleware/requestLogger.middleware.js';
import {
  employeeRoutes,
  rbacAdminRoutes,
  userAdminRoutes,
} from './modules/admin/index.js';
import { auditLogRoutes } from './modules/audit/index.js';
import { authRoutes } from './modules/auth/index.js';
import { documentSequenceRoutes } from './modules/document-sequences/index.js';
import { healthRoutes } from './modules/health/index.js';
import { notificationRoutes } from './modules/notifications/index.js';
import { organizationRoutes, settingsRoutes } from './modules/organization/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);

  // Security & transport optimization
  app.use(helmet());
  app.use(
    cors({
      origin: appConfig.corsOrigins,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
      exposedHeaders: ['X-CSRF-Token'],
    }),
  );
  app.use(compressionMiddleware);

  // Body & cookie parsing with safe payload limits
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser(env.COOKIE_SECRET));

  // Structured HTTP logging
  app.use(requestLogger);

  // Versioned API v1 router
  const apiV1Router = Router();
  apiV1Router.use('/health', healthRoutes);
  apiV1Router.use('/auth', authRoutes);
  apiV1Router.use('/notifications', notificationRoutes);
  apiV1Router.use('/admin/organization', organizationRoutes);
  apiV1Router.use('/admin/settings', settingsRoutes);
  apiV1Router.use('/admin/users', userAdminRoutes);
  apiV1Router.use('/admin/employees', employeeRoutes);
  apiV1Router.use('/admin/document-sequences', documentSequenceRoutes);
  apiV1Router.use('/admin/audit-logs', auditLogRoutes);
  apiV1Router.use('/admin', rbacAdminRoutes);

  app.use(appConfig.apiPrefix, apiV1Router);

  // 404 & centralized error handling
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

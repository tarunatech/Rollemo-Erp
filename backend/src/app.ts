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
import { healthRoutes } from './modules/health/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Security & transport optimization
  app.use(helmet());
  app.use(
    cors({
      origin: appConfig.corsOrigins,
      credentials: true,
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

  // Future ERP domain routes mount here, e.g.:
  // apiV1Router.use('/items', itemRoutes);
  // apiV1Router.use('/sales-orders', salesOrderRoutes);

  app.use(appConfig.apiPrefix, apiV1Router);

  // 404 & centralized error handling
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

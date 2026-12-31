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
import { bomRoutes } from './modules/bom/index.js';
import { customerRoutes } from './modules/customers/index.js';
import { documentRoutes } from './modules/documents/index.js';
import { documentSequenceRoutes } from './modules/document-sequences/index.js';
import { engineeringRoutes } from './modules/engineering/index.js';
import { costingRoutes } from './modules/costing/index.js';
import { dashboardRoutes } from './modules/dashboard/index.js';
import { enquiryRoutes } from './modules/enquiries/index.js';
import { healthRoutes } from './modules/health/index.js';
import { inventoryRoutes } from './modules/inventory/index.js';
import { mrpRoutes } from './modules/mrp/index.js';
import { materialRequestsRoutes } from './modules/material-requests/index.js';
import { procurementRouter } from './modules/procurement/index.js';
import { financeRoutes } from './modules/finance/index.js';
import { dispatchRoutes } from './modules/dispatch/index.js';
import {
  itemMasterImportRoutes,
  partRoutes,
  rawMaterialRoutes,
} from './modules/item-master/index.js';
import { notificationRoutes } from './modules/notifications/index.js';
import { organizationRoutes, settingsRoutes } from './modules/organization/index.js';
import { peopleRoutes } from './modules/people/index.js';
import { productionRoutes } from './modules/production/index.js';
import { qualityRoutes } from './modules/quality/index.js';
import { quotationRoutes } from './modules/quotations/index.js';
import { rfqRoutes } from './modules/rfqs/index.js';
import { salesOrderRoutes } from './modules/sales-orders/index.js';
import { settingsHubRoutes } from './modules/settings/index.js';
import { machineRoutes } from './modules/machines/index.js';
import { reportsRoutes } from './modules/reports/index.js';
import { routingRoutes } from './modules/routing/index.js';
import { vendorRoutes } from './modules/vendors/index.js';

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

  // Body & cookie parsing with safe payload limits (allow 8mb for base64 document uploads)
  const defaultJsonParser = express.json({ limit: '1mb' });
  const uploadJsonParser = express.json({ limit: '8mb' });
  app.use((req, res, next) => {
    if (req.method === 'POST' && /\/vendors\/[^/]+\/documents$/.test(req.path)) {
      uploadJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser(env.COOKIE_SECRET));

  // Structured HTTP logging
  app.use(requestLogger);

  // Versioned API v1 router
  const apiV1Router = Router();
  apiV1Router.use('/health', healthRoutes);
  apiV1Router.use('/auth', authRoutes);
  apiV1Router.use('/dashboard', dashboardRoutes);
  apiV1Router.use('/customers', customerRoutes);
  apiV1Router.use('/documents', documentRoutes);
  apiV1Router.use('/enquiries', enquiryRoutes);
  apiV1Router.use('/rfqs', rfqRoutes);
  apiV1Router.use('/engineering', engineeringRoutes);
  apiV1Router.use('/costing', costingRoutes);
  apiV1Router.use('/quotations', quotationRoutes);
  apiV1Router.use('/sales-orders', salesOrderRoutes);
  apiV1Router.use('/machines', machineRoutes);
  apiV1Router.use('/quality', qualityRoutes);
  apiV1Router.use('/people', peopleRoutes);
  apiV1Router.use('/reports', reportsRoutes);
  apiV1Router.use('/notifications', notificationRoutes);
  apiV1Router.use('/admin/organization', organizationRoutes);
  apiV1Router.use('/admin/settings', settingsRoutes);
  apiV1Router.use('/admin/users', userAdminRoutes);
  apiV1Router.use('/admin/employees', employeeRoutes);
  apiV1Router.use('/admin/document-sequences', documentSequenceRoutes);
  apiV1Router.use('/admin/audit-logs', auditLogRoutes);
  apiV1Router.use('/admin', rbacAdminRoutes);
  apiV1Router.use('/settings', settingsHubRoutes);
  apiV1Router.use('/vendors', vendorRoutes);
  apiV1Router.use('/item-master/raw-materials', rawMaterialRoutes);
  apiV1Router.use('/item-master/parts', partRoutes);
  apiV1Router.use('/item-master/import', itemMasterImportRoutes);
  apiV1Router.use('/boms', bomRoutes);
  apiV1Router.use('/routings', routingRoutes);
  apiV1Router.use('/production', productionRoutes);
  apiV1Router.use('/inventory', inventoryRoutes);
  apiV1Router.use('/mrp', mrpRoutes);
  apiV1Router.use('/material-requests', materialRequestsRoutes);
  apiV1Router.use('/procurement', procurementRouter);
  apiV1Router.use('/finance', financeRoutes);
  apiV1Router.use('/dispatch', dispatchRoutes);

  app.use(appConfig.apiPrefix, apiV1Router);

  // 404 & centralized error handling
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

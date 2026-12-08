import type { Request, Response } from 'express';
import { appConfig } from '../../config/app.config.js';
import { checkDatabaseHealth } from '../../config/database.js';
import { env } from '../../config/env.js';
import type { ApiSuccessResponse } from '../../types/api.types.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

interface HealthStatusPayload {
  status: 'healthy' | 'degraded';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  database: {
    status: 'connected' | 'disconnected';
    latencyMs: number;
    error?: string;
  };
}

export const getHealthStatus = asyncHandler(async (_req: Request, res: Response) => {
  const dbHealth = await checkDatabaseHealth();
  const isHealthy = dbHealth.ok;

  const payload: ApiSuccessResponse<HealthStatusPayload> = {
    success: true,
    data: {
      status: isHealthy ? 'healthy' : 'degraded',
      service: appConfig.name,
      version: appConfig.version,
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      database: {
        status: dbHealth.ok ? 'connected' : 'disconnected',
        latencyMs: dbHealth.latencyMs,
        ...(dbHealth.error ? { error: dbHealth.error } : {}),
      },
    },
  };

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(payload);
});

export const getLiveness = (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: { status: 'ok' },
  });
};

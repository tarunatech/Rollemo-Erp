import type { ErrorRequestHandler } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { sanitizeDatabaseError } from '../database/pool.js';
import type { ApiErrorResponse } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

export const errorMiddleware: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ApiError) {
    const payload: ApiErrorResponse = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof z.ZodError) {
    const payload: ApiErrorResponse = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.flatten(),
      },
    };
    res.status(400).json(payload);
    return;
  }

  logger.error(
    {
      errName: err instanceof Error ? err.name : 'UnknownError',
      errMessage: sanitizeDatabaseError(err),
      path: req.originalUrl,
      method: req.method,
    },
    'Unhandled server error',
  );

  const payload: ApiErrorResponse = {
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message:
        env.NODE_ENV === 'production'
          ? 'An unexpected error occurred'
          : sanitizeDatabaseError(err),
    },
  };

  res.status(500).json(payload);
};

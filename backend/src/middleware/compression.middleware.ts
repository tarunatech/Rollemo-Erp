import compression from 'compression';
import type { Request, Response } from 'express';
import { appConfig } from '../config/app.config.js';

/**
 * Streaming HTTP response compression (gzip/deflate) for low-bandwidth (~4 Mbps) clients.
 * Replaces synchronous compression and manual response overrides with Express's standard
 * streaming compression middleware.
 */
export const compressionMiddleware = compression({
  threshold: appConfig.compression.thresholdBytes,
  filter: (req: Request, res: Response) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  },
});

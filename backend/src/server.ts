import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDatabasePool } from './database/connection.js';
import { documentSequenceService } from './modules/document-sequences/documentSequence.service.js';
import { closeSocketServer, initSocketServer } from './sockets/index.js';
import { logger } from './utils/logger.js';

const app = createApp();
const server = http.createServer(app);

initSocketServer(server);

async function bootstrap() {
  try {
    await documentSequenceService.ensureDefaultsSeeded();
  } catch (err) {
    logger.warn({ err }, 'Failed to seed default document sequences on startup');
  }

  server.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, apiPrefix: env.API_PREFIX, env: env.NODE_ENV },
      'Rollamo ERP backend listening',
    );
  });
}

void bootstrap();

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down server gracefully');
  const finalizeShutdown = async () => {
    await closeSocketServer();
    await closeDatabasePool();
    logger.info('Server shutdown complete');
    process.exit(0);
  };

  if (!server.listening) {
    await finalizeShutdown();
    return;
  }

  server.close(() => {
    void finalizeShutdown();
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

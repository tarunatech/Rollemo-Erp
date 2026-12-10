import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDatabasePool } from './database/connection.js';
import { closeSocketServer, initSocketServer } from './sockets/index.js';
import { logger } from './utils/logger.js';

const app = createApp();
const server = http.createServer(app);

initSocketServer(server);

server.listen(env.PORT, () => {
  logger.info(
    { port: env.PORT, apiPrefix: env.API_PREFIX, env: env.NODE_ENV },
    'Rollamo ERP backend listening',
  );
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down server gracefully');
  server.close(async () => {
    await closeSocketServer();
    await closeDatabasePool();
    logger.info('Server shutdown complete');
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

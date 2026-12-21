import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info('ResourceBooking API started', {
    port: env.PORT,
    environment: env.NODE_ENV,
    docs: `http://localhost:${env.PORT}/api/docs`,
  });
});

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down HTTP server', { signal });

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close((error) => {
    void prisma
      .$disconnect()
      .catch((disconnectError: unknown) => {
        logger.error('Prisma disconnect failed', {
          error:
            disconnectError instanceof Error ? disconnectError.message : String(disconnectError),
        });
      })
      .finally(() => {
        clearTimeout(forceExitTimer);
        process.exit(error ? 1 : 0);
      });
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});

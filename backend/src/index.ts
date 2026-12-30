import 'dotenv/config';
import type { Server } from 'node:http';
import { createApp } from './api/app.js';
import { closeAllStreams } from './api/sse.js';
import { config } from './config.js';
import { shutdownAnalytics } from './lib/analytics.js';
import { logger } from './lib/logger.js';
import { startMetricsServer } from './lib/metrics.js';
import { prisma } from './lib/prisma.js';
import { startCleanupScheduler } from './services/cleanup.js';
import { startEventBridge, stopEventBridge } from './services/events.js';
import { createSmtpServer } from './smtp/server.js';

/** A server that can't bind its port must not keep running as if it were healthy. */
function exitOnListenError(error: Error, server: string) {
  logger.fatal({ err: error }, `${server} server could not start`);
  process.exit(1);
}

let shuttingDown = false;

const httpServer: Server = createApp().listen(config.api.port, config.api.host, (error?: Error) => {
  // Express 5 also calls this callback when listening fails (e.g. the port is in use).
  if (error) return exitOnListenError(error, 'API');
  logger.info({ port: config.api.port, domain: config.mailDomain }, 'API listening');
});

const smtpServer = config.smtp.enabled ? createSmtpServer() : null;
smtpServer?.on('error', (error) => {
  // Client connection errors are reported here too; only a failure to listen is fatal.
  if (!smtpServer.server.listening && !shuttingDown) return exitOnListenError(error, 'SMTP');
  logger.error({ err: error }, 'SMTP server error');
});
smtpServer?.listen(config.smtp.port, config.smtp.host, () => {
  logger.info({ port: config.smtp.port, hostname: config.smtp.hostname }, 'SMTP listening');
});

const metricsServer = startMetricsServer();
startEventBridge();
const stopCleanup = config.cleanup.enabled ? startCleanupScheduler(config.cleanup.intervalMs) : null;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out');
    process.exit(1);
  }, 15_000);
  forceExit.unref();

  stopCleanup?.();
  // Long-lived event streams would otherwise keep the HTTP server open until the timeout.
  closeAllStreams();
  httpServer.closeIdleConnections();
  await Promise.allSettled([
    new Promise<void>((resolve) => httpServer.close(() => resolve())),
    new Promise<void>((resolve) => (smtpServer ? smtpServer.close(() => resolve()) : resolve())),
    new Promise<void>((resolve) => (metricsServer ? metricsServer.close(() => resolve()) : resolve())),
  ]);
  await Promise.allSettled([stopEventBridge(), prisma.$disconnect(), shutdownAnalytics()]);
  logger.info('shutdown complete');
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'unhandled rejection'));

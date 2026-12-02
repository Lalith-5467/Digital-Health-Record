import http from 'http';
import app from './src/app';
import { config } from './src/config/env';
import { initSocketServer } from './src/socket';
import { EmailService } from './src/services/email.service';
import { prisma } from './src/config/prisma';

const PORT = config.port || 5000;
const MAX_PORT_RETRIES = 4;
const PORT_RETRY_DELAY_MS = 600;

const httpServer = http.createServer(app);
const io = initSocketServer(httpServer);

let listenAttempts = 0;
let isShuttingDown = false;
let retryTimer: NodeJS.Timeout | null = null;

function bindServer() {
  httpServer.listen(PORT, () => {
    listenAttempts = 0;
    console.log(`=========================================`);
    console.log(`  DHR Backend Service is running`);
    console.log(`  Port: http://localhost:${PORT}`);
    console.log(`  Health check: http://localhost:${PORT}/api/health`);
    console.log(`  Realtime Socket.IO: Active`);
    console.log(`  Environment: ${config.nodeEnv}`);
    console.log(`=========================================`);

    // Asynchronously verify and warm up the pooled SMTP transporter once at startup
    EmailService.verifyConnection().catch(() => {});
  });
}

httpServer.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE' && !isShuttingDown) {
    if (listenAttempts < MAX_PORT_RETRIES) {
      listenAttempts += 1;
      console.warn(
        `[Server] Port ${PORT} is temporarily in use; retrying (${listenAttempts}/${MAX_PORT_RETRIES})...`
      );
      retryTimer = setTimeout(() => {
        if (!isShuttingDown) {
          bindServer();
        }
      }, PORT_RETRY_DELAY_MS);
      return;
    }
    console.error(
      `[Server] Port ${PORT} is already in use by another backend process. Stop the other server or keep only one "npm run dev" running.`
    );
    process.exit(1);
  }

  console.error('[Server] HTTP server error:', err);
  process.exit(1);
});

const shutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  console.log(`[Server] Received ${signal}; closing connections cleanly...`);
  const forceExitTimer = setTimeout(() => process.exit(0), 2500);
  forceExitTimer.unref?.();

  try {
    io.close();
    if (typeof (httpServer as any).closeAllConnections === 'function') {
      (httpServer as any).closeAllConnections();
    }
    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
    await prisma.$disconnect().catch(() => {});
  } finally {
    if (signal === 'SIGUSR2') {
      process.kill(process.pid, 'SIGUSR2');
    } else {
      process.exit(0);
    }
  }
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGUSR2', () => void shutdown('SIGUSR2'));

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled Promise Rejection (process kept alive):', reason);
});

process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
  console.error('[Server] Uncaught Exception:', err);
  if (err?.code === 'EADDRINUSE' || err?.code === 'EACCES') {
    process.exit(1);
  }
});

bindServer();

